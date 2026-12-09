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

namespace KonradMichalik\PagetreeFacets\Tab;

use KonradMichalik\PagetreeFacets\Api\FilterContext;
use KonradMichalik\PagetreeFacets\Service\ContentQueryHelper;
use KonradMichalik\PagetreeFacets\Token\Token;
use TYPO3\CMS\Core\Context\Context;
use TYPO3\CMS\Core\Database\Connection;
use TYPO3\CMS\Core\Database\Query\QueryBuilder;
use TYPO3\CMS\Core\DataHandling\History\RecordHistoryStore;

/**
 * ActivityTab.
 *
 * Presets over the page's EFFECTIVE change date:
 * GREATEST(pages.tstamp, MAX(tt_content.tstamp)) - content changes count,
 * a page whose text was edited yesterday is "recently updated" even if the
 * page record itself was not touched. Deliberately NOT SYS_LASTCHANGED
 * (only written on FE rendering; unreliable for BE-only or migrated pages).
 *
 * @author Konrad Michalik <hej@konradmichalik.dev>
 */
final class ActivityTab extends AbstractPagesQueryTab
{
    private const PRESETS = ['<7d', '<30d', '<6m', '<1y', '>6m', '>1y'];

    public function __construct(ContentQueryHelper $queryHelper, private readonly Context $context)
    {
        parent::__construct($queryHelper);
    }

    public function getIdentifier(): string
    {
        return 'activity';
    }

    public function getLabel(): string
    {
        return 'LLL:EXT:typo3_pagetree_facets/Resources/Private/Language/locallang.xlf:tab.activity';
    }

    public function getGroup(): string
    {
        return 'LLL:EXT:typo3_pagetree_facets/Resources/Private/Language/locallang.xlf:group.state';
    }

    public function getTokenKeys(): array
    {
        return ['updated', 'created', 'by', 'createdby'];
    }

    public function resolvePageUids(Token $token, FilterContext $context): array
    {
        return match ($token->key) {
            'updated' => $this->resolveUpdated($token->firstValue(), $context),
            'created' => $this->resolveTimestampField('crdate', $token->firstValue(), $context),
            'by' => $this->resolveBy($token->firstValue(), $context, RecordHistoryStore::ACTION_MODIFY),
            'createdby' => $this->resolveBy($token->firstValue(), $context, RecordHistoryStore::ACTION_ADD),
            default => [],
        };
    }

    /**
     * @return array{fields: list<array<string, mixed>>}
     */
    public function getModalConfiguration(FilterContext $context): array
    {
        $lll = 'LLL:EXT:typo3_pagetree_facets/Resources/Private/Language/locallang.xlf:activity.';
        // Own units per field: "untouched" is wrong wording for a creation date.
        $presetOptions = static fn (string $prefix): array => array_map(
            static fn (string $preset): array => ['value' => $preset, 'label' => $prefix.ltrim($preset, '<>').'.'.$preset[0]],
            self::PRESETS,
        );

        $currentUser = [
            'uid' => (int) ($context->backendUser->user['uid'] ?? 0),
            'username' => (string) ($context->backendUser->user['username'] ?? ''),
        ];
        // Mirrors the access check of the users endpoint. be_users is adminOnly in
        // core TCA, so editors usually cannot get the grant and keep only "Me".
        $searchable = $context->backendUser->check('tables_select', 'be_users');

        return [
            'fields' => [
                ['type' => 'radio-presets', 'name' => 'updated', 'label' => $lll.'updated', 'options' => $presetOptions($lll.'preset.')],
                ['type' => 'radio-presets', 'name' => 'created', 'label' => $lll.'created', 'options' => $presetOptions($lll.'created.preset.')],
                [
                    'type' => 'user-picker',
                    'name' => 'by',
                    'label' => $lll.'by',
                    'options' => [],
                    // Lets the modal pin "Me" as a suggestion without a round
                    // trip - the current user's own record is already loaded.
                    'currentUser' => $currentUser,
                    'searchable' => $searchable,
                ],
                [
                    'type' => 'user-picker',
                    'name' => 'createdby',
                    'label' => $lll.'createdby',
                    'options' => [],
                    'currentUser' => $currentUser,
                    'searchable' => $searchable,
                ],
            ],
        ];
    }

    /**
     * One query for both directions, with the content dimension as a
     * correlated (NOT) EXISTS: "<30d" is own-stamp recent OR recent content;
     * ">1y" is own-stamp stale AND no content newer than the threshold. The
     * earlier union/subtract implementation materialized most of the tree
     * into PHP for ">"-presets ("untouched for a year" matches almost
     * everything on a mature installation).
     *
     * @return list<int>
     */
    private function resolveUpdated(string $preset, FilterContext $context): array
    {
        [$operator, $threshold] = $this->parsePreset($preset);
        if (null === $operator) {
            return [];
        }

        return $this->fetchPageUids($context, function (QueryBuilder $queryBuilder) use ($operator, $threshold, $context): void {
            $ownStamp = $queryBuilder->expr()->comparison(
                'tstamp',
                '<' === $operator ? '>=' : '<',
                $queryBuilder->createNamedParameter($threshold, Connection::PARAM_INT),
            );
            $recentContent = $this->queryHelper->createRecordsExistExpression(
                'tt_content',
                'pid',
                $context,
                $queryBuilder->expr()->comparison(
                    'tt_content.tstamp',
                    '>=',
                    $queryBuilder->createNamedParameter($threshold, Connection::PARAM_INT),
                ),
            );
            if ('<' === $operator) {
                $queryBuilder->andWhere($queryBuilder->expr()->or($ownStamp, $recentContent));
            } else {
                $queryBuilder->andWhere($ownStamp, 'NOT '.$recentContent);
            }
        });
    }

    /**
     * @return list<int>
     */
    private function resolveTimestampField(string $field, string $preset, FilterContext $context): array
    {
        [$operator, $threshold] = $this->parsePreset($preset);
        if (null === $operator) {
            return [];
        }
        $comparison = '<' === $operator ? '>=' : '<';

        return $this->fetchPageUids($context, static function (QueryBuilder $queryBuilder) use ($field, $comparison, $threshold): void {
            $queryBuilder->andWhere(
                $queryBuilder->expr()->comparison($field, $comparison, $queryBuilder->createNamedParameter($threshold, Connection::PARAM_INT)),
            );
        });
    }

    /**
     * Pages the given BE user has touched, resolved via sys_history
     * (cruser_id was removed from the core in v12). v1 limitation: page
     * records only - content-element edits by the user do not surface the
     * page here.
     *
     * @return list<int>
     */
    private function resolveBy(string $value, FilterContext $context, int $actionType): array
    {
        $userId = 'me' === $value ? (int) ($context->backendUser->user['uid'] ?? 0) : (int) $value;
        if ($userId <= 0) {
            return [];
        }

        $queryBuilder = $this->queryHelper->createQueryBuilder('sys_history', $context);
        $queryBuilder->getRestrictions()->removeAll();
        $queryBuilder
            ->select('history.recuid')
            ->distinct()
            ->from('sys_history', 'history')
            // recuid of a translation is the translation's own uid, which the
            // tree never renders.
            ->innerJoin('history', 'pages', 'page', (string) $queryBuilder->expr()->and(
                $queryBuilder->expr()->eq('page.uid', $queryBuilder->quoteIdentifier('history.recuid')),
                $queryBuilder->expr()->eq('page.sys_language_uid', $queryBuilder->createNamedParameter(0, Connection::PARAM_INT)),
            ))
            ->where(
                $queryBuilder->expr()->eq('history.tablename', $queryBuilder->createNamedParameter('pages')),
                $queryBuilder->expr()->eq('history.userid', $queryBuilder->createNamedParameter($userId, Connection::PARAM_INT)),
                // Without this the two keys would be indistinguishable and "edited
                // by" would also claim pages the user only ever created (and moves,
                // deletes and stage changes on top).
                $queryBuilder->expr()->eq('history.actiontype', $queryBuilder->createNamedParameter($actionType, Connection::PARAM_INT)),
            );

        return array_map(intval(...), $queryBuilder->executeQuery()->fetchFirstColumn());
    }

    /**
     * "<30d" -> ['<', now - 30 days]; ">1y" -> ['>', now - 1 year].
     *
     * @return array{0: '<'|'>'|null, 1: int}
     */
    private function parsePreset(string $preset): array
    {
        if (1 !== preg_match('/^(?<op>[<>])(?<num>\d+)(?<unit>[dmy])$/', $preset, $match)) {
            return [null, 0];
        }
        $seconds = (int) $match['num'] * match ($match['unit']) {
            'd' => 86400,
            'm' => 86400 * 30,
            'y' => 86400 * 365,
        };

        return [$match['op'], (int) $this->context->getPropertyFromAspect('date', 'timestamp') - $seconds];
    }
}
