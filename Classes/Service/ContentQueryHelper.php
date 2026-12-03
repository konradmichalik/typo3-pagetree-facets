<?php

declare(strict_types=1);

/*
 * This file is part of the "typo3_pagetree_facets" TYPO3 CMS extension.
 *
 * (c) 2026 Konrad Michalik <hej@konradmichalik.dev>
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

namespace KonradMichalik\PagetreeFacets\Service;

use KonradMichalik\PagetreeFacets\Api\FilterContext;
use TYPO3\CMS\Core\Database\{Connection, ConnectionPool};
use TYPO3\CMS\Core\Database\Query\QueryBuilder;
use TYPO3\CMS\Core\Database\Query\Restriction\{DeletedRestriction, WorkspaceRestriction};
use TYPO3\CMS\Core\Schema\Field\{DateTimeFieldType, FieldTypeInterface, NumberFieldType};
use TYPO3\CMS\Core\Schema\SearchableSchemaFieldsCollector;

/**
 * Shared query building for everything that looks at tt_content or record
 * tables: is:empty, ce:<CType>, table:/record:/text:. Single place to keep
 * deleted/workspace restrictions consistent - and the place where a future
 * language dimension (translation gaps on CE level) will dock.
 */
/*
 * Not final: the single service the engine unit tests need to replace with a
 * test double (mocking a QueryBuilder chain instead would test nothing).
 */

/**
 * ContentQueryHelper.
 *
 * @author Konrad Michalik <hej@konradmichalik.dev>
 */
class ContentQueryHelper
{
    /**
     * Doktypes that naturally carry no content - excluded from "is:empty"
     * and "seo:*" so shortcuts/folders do not flood the results.
     */
    public const NON_CONTENT_DOKTYPES = [3, 4, 7, 199, 254, 255]; // external, shortcut, mountpoint, spacer, sysfolder, recycler

    /**
     * Hard cap on the LIKE-based text searches only (never on set-inversion
     * queries like is:empty, where a truncated set would flip absent pages to
     * false positives). Guards against pathological phrases materializing
     * six-digit UID arrays. Above the cap results may be incomplete - but a
     * tree "narrowed" to 10k+ matches is not usably filtered anyway, and in
     * the AND intersection truncation can only drop matches, never invent one.
     */
    private const TEXT_MATCH_LIMIT = 10000;

    public function __construct(
        private readonly ConnectionPool $connectionPool,
        private readonly SearchableSchemaFieldsCollector $searchableFieldsCollector,
    ) {}

    public function createQueryBuilder(string $table, FilterContext $context): QueryBuilder
    {
        $queryBuilder = $this->connectionPool->getQueryBuilderForTable($table);
        $queryBuilder->getRestrictions()
            ->removeAll()
            ->add(new DeletedRestriction())
            ->add(new WorkspaceRestriction($context->workspaceId));

        return $queryBuilder;
    }

    /**
     * The filtered tree only renders default-language pages, so a translation
     * row in a result set would inflate the live count and the uid IN (...)
     * list without ever showing up. Not part of createQueryBuilder(), because
     * the translation lookups of the translations facet query pages for exactly
     * those rows.
     */
    public function restrictToDefaultLanguage(QueryBuilder $queryBuilder): void
    {
        $queryBuilder->andWhere(
            $queryBuilder->expr()->eq('sys_language_uid', $queryBuilder->createNamedParameter(0, Connection::PARAM_INT)),
        );
    }

    /**
     * Page UIDs that have at least one record of the given table.
     * Hidden records count (a page with five disabled elements is not empty).
     *
     * For "pages" the record IS the page, so its own uid is the answer -
     * reading pid there would return the matching page's PARENT, which turns
     * "find pages:5" into "find the page above pages:5".
     *
     * @param array<string, mixed>                                                          $parameters
     * @param array<string, \Doctrine\DBAL\ArrayParameterType|\Doctrine\DBAL\ParameterType> $parameterTypes
     *
     * @return list<int>
     */
    public function getPageUidsWithRecords(string $table, FilterContext $context, ?string $andWhere = null, array $parameters = [], array $parameterTypes = []): array
    {
        $pageUidColumn = 'pages' === $table ? 'uid' : 'pid';
        $queryBuilder = $this->createQueryBuilder($table, $context);
        $queryBuilder
            ->select($pageUidColumn)
            ->distinct()
            ->from($table)
            ->where($queryBuilder->expr()->gt($pageUidColumn, $queryBuilder->createNamedParameter(0, Connection::PARAM_INT)));
        if (null !== $andWhere) {
            $queryBuilder->andWhere($andWhere);
        }
        if ('pages' === $table) {
            $this->restrictToDefaultLanguage($queryBuilder);
        }
        foreach ($parameters as $name => $value) {
            // Array values NEED an explicit array parameter type - a plain
            // setParameter() silently produces broken SQL for IN(:param).
            // Passing null as the type throws in v14 (Doctrine DBAL requires a
            // concrete type), so fall back to setParameter's own default.
            if (isset($parameterTypes[$name])) {
                $queryBuilder->setParameter($name, $value, $parameterTypes[$name]);
            } else {
                $queryBuilder->setParameter($name, $value);
            }
        }

        return array_map(intval(...), $queryBuilder->executeQuery()->fetchFirstColumn());
    }

    /**
     * Page UIDs of records in $table matching ALL given field=value conditions
     * (AND). A value with a leading and/or trailing '*' is LIKE-matched (the
     * wildcard becomes SQL '%'), everything else is an exact match. Field
     * names are taken as raw SQL identifiers - whitelisting them against the
     * table's TCA columns is the caller's responsibility, not this method's.
     *
     * @param array<string, string> $conditions field => value, ANDed
     *
     * @return list<int>
     */
    public function getPageUidsWithFieldMatch(string $table, array $conditions, FilterContext $context): array
    {
        if ([] === $conditions) {
            return $this->getPageUidsWithRecords($table, $context);
        }

        $queryBuilder = $this->createQueryBuilder($table, $context);
        $expressions = [];
        $parameters = [];
        $index = 0;
        foreach ($conditions as $field => $value) {
            $placeholder = 'facetsRawValue'.$index++;
            $expressions[] = $this->isWildcardValue($value)
                ? $queryBuilder->expr()->like($field, ':'.$placeholder)
                : $queryBuilder->expr()->eq($field, ':'.$placeholder);
            $parameters[$placeholder] = $this->wildcardValue($queryBuilder, $value);
        }

        return $this->getPageUidsWithRecords(
            $table,
            $context,
            (string) $queryBuilder->expr()->and(...$expressions),
            $parameters,
        );
    }

    /**
     * LIKE search across the table's searchable schema fields (the same set
     * the core live search uses via SearchableSchemaFieldsCollector; in v14
     * the former ctrl.searchFields TCA option no longer exists). Deliberate
     * limits: LIKE only, no fulltext index, no arbitrary field=value matching.
     *
     * @return list<int> page UIDs containing matching records
     */
    public function getPageUidsWithTextMatch(string $table, string $needle, FilterContext $context): array
    {
        $needle = trim($needle);
        if ('' === $needle) {
            return [];
        }

        $queryBuilder = $this->createQueryBuilder($table, $context);
        $likes = $this->buildLikeConstraints($table, $needle, $queryBuilder);
        if ([] === $likes) {
            return [];
        }
        $queryBuilder
            ->select('pid')
            ->distinct()
            ->from($table)
            ->where(
                $queryBuilder->expr()->gt('pid', $queryBuilder->createNamedParameter(0, Connection::PARAM_INT)),
                $queryBuilder->expr()->or(...$likes),
            )
            ->setMaxResults(self::TEXT_MATCH_LIMIT);

        return array_map(intval(...), $queryBuilder->executeQuery()->fetchFirstColumn());
    }

    /**
     * Page UIDs whose OWN record matches the freetext - LIKE across the pages
     * schema's searchable fields plus a direct uid match for numeric input.
     * This is the engine's defined freetext semantics when combined with
     * tokens (independent of how the core combines searchParts and searchUids).
     *
     * @return list<int>
     */
    public function getMatchingPageUids(string $needle, FilterContext $context): array
    {
        $needle = trim($needle);
        if ('' === $needle) {
            return [];
        }

        $queryBuilder = $this->createQueryBuilder('pages', $context);
        $conditions = $this->buildLikeConstraints('pages', $needle, $queryBuilder);
        if (ctype_digit($needle)) {
            $conditions[] = $queryBuilder->expr()->eq('uid', $queryBuilder->createNamedParameter((int) $needle, Connection::PARAM_INT));
        }
        if ([] === $conditions) {
            return [];
        }
        $queryBuilder
            ->select('uid')
            ->from('pages')
            ->where($queryBuilder->expr()->or(...$conditions))
            ->setMaxResults(self::TEXT_MATCH_LIMIT);
        $this->restrictToDefaultLanguage($queryBuilder);

        return array_map(intval(...), $queryBuilder->executeQuery()->fetchFirstColumn());
    }

    /**
     * "EXISTS (SELECT ...)" sub-select testing for at least one record in
     * $table whose $correlationColumn points at the outer query's pages.uid -
     * the building block that lets set-inversion criteria (is:empty,
     * untouched-since presets, missing translations) run as ONE query instead
     * of materializing full-table UID sets into PHP and subtracting there.
     *
     * $andWhere is raw SQL appended to the sub-select; any named parameters in
     * it must be created on the OUTER query builder (the one that executes).
     * $alias is required when $table equals the outer table (self-join on
     * pages), optional otherwise.
     */
    public function createRecordsExistExpression(string $table, string $correlationColumn, FilterContext $context, string $andWhere = '', string $alias = ''): string
    {
        $alias = '' !== $alias ? $alias : $table;
        $subQueryBuilder = $this->createQueryBuilder($table, $context);
        $subQueryBuilder
            ->select($alias.'.uid')
            ->from($table, $alias === $table ? null : $alias)
            ->where($subQueryBuilder->expr()->eq(
                $alias.'.'.$correlationColumn,
                $subQueryBuilder->quoteIdentifier('pages.uid'),
            ));
        if ('' !== $andWhere) {
            $subQueryBuilder->andWhere($andWhere);
        }

        return 'EXISTS ('.$subQueryBuilder->getSQL().')';
    }

    private function isWildcardValue(string $value): bool
    {
        return str_starts_with($value, '*') || str_ends_with($value, '*');
    }

    /**
     * Strips the leading/trailing '*' and escapes literal '%'/'_' in what
     * remains, so those characters in the user's value cannot act as SQL
     * wildcards themselves.
     */
    private function wildcardValue(QueryBuilder $queryBuilder, string $value): string
    {
        if (!$this->isWildcardValue($value)) {
            return $value;
        }
        $literal = $queryBuilder->escapeLikeWildcards(trim($value, '*'));

        return (str_starts_with($value, '*') ? '%' : '').$literal.(str_ends_with($value, '*') ? '%' : '');
    }

    /**
     * LIKE constraints across a table's searchable string fields. Numeric and
     * datetime fields are skipped: a LIKE against them is meaningless and errors
     * on stricter platforms (e.g. PostgreSQL). Mirrors the core live search.
     *
     * @return list<string>
     */
    private function buildLikeConstraints(string $table, string $needle, QueryBuilder $queryBuilder): array
    {
        $wildcard = '%'.$queryBuilder->escapeLikeWildcards($needle).'%';
        $constraints = [];
        /** @var FieldTypeInterface $field */
        foreach ($this->searchableFieldsCollector->getFields($table) as $field) {
            if ($field instanceof NumberFieldType || $field instanceof DateTimeFieldType) {
                continue;
            }
            $constraints[] = $queryBuilder->expr()->like(
                $field->getName(),
                $queryBuilder->createNamedParameter($wildcard),
            );
        }

        return $constraints;
    }
}
