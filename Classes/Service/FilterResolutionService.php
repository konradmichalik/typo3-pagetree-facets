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

use KonradMichalik\PagetreeFacets\Api\{FacetInterface, FilterContext};
use KonradMichalik\PagetreeFacets\Token\Token;

use function array_slice;
use function count;

/**
 * FilterResolutionService.
 *
 * The engine's resolve pipeline, extracted from PageTreeFilterListener so the
 * modal's live match-count endpoint (FacetsModalController::count()) can run the
 * exact same criteria resolution the listener applies to the tree, instead of a
 * second, divergent implementation. Per-token facet resolution, hash-based AND
 * intersection, then post-filtering by site and by page-subtree scope - see
 * PageTreeFilterListener's docblock for why both scopes are applied as a
 * post-filter rather than materializing a subtree upfront.
 *
 * @author Konrad Michalik <hej@konradmichalik.dev>
 */
final readonly class FilterResolutionService
{
    /**
     * The core binds the UIDs as one array parameter, twice in a workspace, and the
     * statement fails above the placeholder limit (about 32,000 on SQLite).
     */
    private const MAX_UIDS = 30000;

    /**
     * Every criterion costs at least one query and a phrase is free user input.
     * Counts resolved criteria, unknown tokens cost nothing. The rest is ignored.
     */
    private const MAX_CRITERIA = 25;

    public function __construct(
        private FacetRegistry $facetRegistry,
        private SiteScopeService $siteScopeService,
        private PageSubtreeScopeService $pageSubtreeScopeService,
        private ContentQueryHelper $queryHelper,
    ) {}

    /**
     * @param list<Token> $tokens
     *
     * @return list<int>|null null = only unknown/scope tokens were given, nothing
     *                        to resolve - the caller decides how to treat "no criteria"
     */
    public function resolve(array $tokens, FilterContext $context): ?array
    {
        $uidSets = $this->resolveUidSets($tokens, $context);
        if ([] === $uidSets) {
            return null;
        }

        // A custom FacetInterface/FilterOptionInterface implementation is not
        // required to return unique UIDs (built-in ones already do: pages-table
        // queries select a primary key, record-table lookups use ->distinct()).
        // intersect() preserves whatever duplicates its first set carries, so
        // normalizing here keeps count() (below) in agreement with
        // PageTreeFilterListener, which applies its own array_unique() to this
        // same resolve() result before using it as $searchUids.
        $uids = array_values(array_unique($this->intersect($uidSets)));

        // Site scope: post-filter the (small) result set instead of
        // materializing the site subtree upfront.
        if (null !== $context->siteIdentifier && [] !== $uids) {
            $uids = $this->siteScopeService->filterUidsBySite($uids, $context->siteIdentifier);
        }

        // Page scope ("under:<uid>"): same treatment, post-filter by rootline
        // rather than materializing the scope page's subtree upfront.
        $pageScope = $this->extractPageScope($tokens);
        if (null !== $pageScope && [] !== $uids) {
            $uids = $this->pageSubtreeScopeService->filterUidsUnderPage($uids, $pageScope);
        }

        return $uids;
    }

    /**
     * resolve() cut to the ceiling, so the tree and the live count agree on one list.
     *
     * @param list<Token> $tokens
     *
     * @return array{uids: list<int>, truncated: bool}|null
     */
    public function resolveWithinLimit(array $tokens, FilterContext $context): ?array
    {
        $uids = $this->resolve($tokens, $context);
        if (null === $uids) {
            return null;
        }

        $limit = $context->workspaceId > 0 ? intdiv(self::MAX_UIDS, 2) : self::MAX_UIDS;
        if (count($uids) <= $limit) {
            return ['uids' => $uids, 'truncated' => false];
        }

        // Sorted, so the same phrase always keeps the same pages.
        sort($uids);

        return ['uids' => array_slice($uids, 0, $limit), 'truncated' => true];
    }

    /**
     * @param list<Token> $tokens
     *
     * @return array{count: int, truncated: bool}|null
     */
    public function count(array $tokens, FilterContext $context): ?array
    {
        $result = $this->resolveWithinLimit($tokens, $context);

        return null === $result ? null : ['count' => count($result['uids']), 'truncated' => $result['truncated']];
    }

    /**
     * Hash-based AND intersection: array_intersect() sorts both sides
     * (O(n log n) per pair), which adds up on the 10k+ UID sets broad criteria
     * produce. An empty running result ends the loop - every further AND
     * stays empty.
     *
     * @param non-empty-list<list<int>> $uidSets
     *
     * @return list<int>
     */
    private function intersect(array $uidSets): array
    {
        $uids = array_shift($uidSets);
        foreach ($uidSets as $set) {
            if ([] === $uids) {
                break;
            }
            $lookup = array_flip($set);
            $uids = array_values(array_filter($uids, static fn (int $uid): bool => isset($lookup[$uid])));
        }

        return $uids;
    }

    /**
     * Resolve each keyed token to its page-UID set via the owning facet; freetext
     * is resolved by us (pages searchFields LIKE + numeric uid) and intersected
     * like any other criterion, rather than relying on the core's searchParts
     * whose combined OR/AND semantics with our result would be unverified.
     *
     * @param list<Token> $tokens
     *
     * @return list<list<int>> [[]] when a criterion matched nothing, [] without any criterion
     */
    private function resolveUidSets(array $tokens, FilterContext $context): array
    {
        $facetByKey = $this->indexFacetsByTokenKey($context);

        $uidSets = [];
        $seen = [];
        foreach ($tokens as $token) {
            // A literally repeated token ("doktype:1 doktype:1") resolves to
            // the same set, and ANDing a set with itself is a no-op - skip the
            // duplicate query instead.
            if (isset($seen[$token->raw])) {
                continue;
            }
            $seen[$token->raw] = true;
            $uids = $this->resolveToken($token, $facetByKey, $context);
            if (null === $uids) {
                continue;
            }
            // ANDed with an empty set, every remaining criterion stays empty.
            if ([] === $uids) {
                return [[]];
            }
            $uidSets[] = $uids;
            if (self::MAX_CRITERIA === count($uidSets)) {
                break;
            }
        }

        return $uidSets;
    }

    /**
     * Resolve the (per-user config-filtered) facet set once for the whole
     * phrase and index it by token key, instead of re-running getFacets() via
     * findFacetForToken() for every token. First-seen wins, mirroring the
     * priority order findFacetForToken() would return.
     *
     * @return array<string, FacetInterface>
     */
    private function indexFacetsByTokenKey(FilterContext $context): array
    {
        $facetByKey = [];
        foreach ($this->facetRegistry->getFacets($context->backendUser) as $facet) {
            foreach ($facet->getTokenKeys() as $key) {
                $facetByKey[$key] ??= $facet;
            }
        }

        return $facetByKey;
    }

    /**
     * @param array<string, FacetInterface> $facetByKey
     *
     * @return list<int>|null null when the token is not a criterion
     */
    private function resolveToken(Token $token, array $facetByKey, FilterContext $context): ?array
    {
        if ($token->isFreetext()) {
            return $this->queryHelper->getMatchingPageUids($token->firstValue(), $context);
        }
        if ('site' === $token->key || 'under' === $token->key) {
            return null; // scope, not a criterion - handled separately
        }

        // An unknown token (e.g. uninstalled provider) is ignored, never an error.
        return ($facetByKey[$token->key] ?? null)?->resolvePageUids($token, $context);
    }

    /**
     * @param list<Token> $tokens
     */
    private function extractPageScope(array $tokens): ?int
    {
        foreach ($tokens as $token) {
            if ('under' === $token->key) {
                $uid = (int) $token->firstValue();

                return $uid > 0 ? $uid : null;
            }
        }

        return null;
    }
}
