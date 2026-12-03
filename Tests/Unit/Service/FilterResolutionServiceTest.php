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

namespace KonradMichalik\PagetreeFacets\Tests\Unit\Service;

use KonradMichalik\PagetreeFacets\Api\FilterContext;
use KonradMichalik\PagetreeFacets\Service\{ContentQueryHelper, FacetRegistry, PageAncestryService, PageSubtreeScopeService, SiteScopeService};
use KonradMichalik\PagetreeFacets\Service\FilterResolutionService;
use KonradMichalik\PagetreeFacets\Tests\Unit\Fixture\{CollectingEventDispatcher, StubFacet};
use KonradMichalik\PagetreeFacets\Token\Token;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use TYPO3\CMS\Core\Authentication\BackendUserAuthentication;
use TYPO3\CMS\Core\Configuration\ExtensionConfiguration;
use TYPO3\CMS\Core\Exception\SiteNotFoundException;
use TYPO3\CMS\Core\Site\Entity\Site;
use TYPO3\CMS\Core\Site\SiteFinder;

/**
 * FilterResolutionServiceTest.
 *
 * Extracted from PageTreeFilterListenerTest's own fixtures - this is the same
 * engine contract (AND intersection, site/page scope), tested directly against
 * the service rather than through the event-adapter shape.
 *
 * @author Konrad Michalik <hej@konradmichalik.dev>
 */
final class FilterResolutionServiceTest extends TestCase
{
    #[Test]
    public function singleCriterionResolvesMatchingUids(): void
    {
        $uids = $this->createService()->resolve(
            [new Token('doktype', ['1'], 'doktype:1')],
            $this->createContext(),
        );

        self::assertSame([10, 20, 30, 40], $uids);
    }

    #[Test]
    public function multipleCriteriaAreIntersected(): void
    {
        $uids = $this->createService()->resolve(
            [new Token('doktype', ['1'], 'doktype:1'), new Token('is', ['empty'], 'is:empty')],
            $this->createContext(),
        );

        self::assertSame([20, 40], $uids);
    }

    #[Test]
    public function countReturnsTheSizeOfTheResolvedResult(): void
    {
        self::assertSame(['count' => 2, 'truncated' => false], $this->createService()->count(
            [new Token('doktype', ['1'], 'doktype:1'), new Token('is', ['empty'], 'is:empty')],
            $this->createContext(),
        ));
    }

    #[Test]
    public function countIsNullWhenResolveIsNull(): void
    {
        self::assertNull($this->createService()->count(
            [new Token('status', ['3'], 'status:3')],
            $this->createContext(),
        ));
    }

    #[Test]
    public function emptyIntersectionResolvesToAnEmptyListRatherThanNull(): void
    {
        $uids = $this->createService()->resolve(
            [new Token('is', ['hidden'], 'is:hidden'), new Token('is', ['empty'], 'is:empty')],
            $this->createContext(),
        );

        self::assertSame([], $uids);
    }

    #[Test]
    public function onlyUnknownOrScopeTokensResolveToNull(): void
    {
        self::assertNull($this->createService()->resolve(
            [new Token('status', ['3'], 'status:3')],
            $this->createContext(),
        ));

        self::assertNull($this->createService()->resolve(
            [new Token('under', ['5'], 'under:5')],
            $this->createContext(),
        ));
    }

    #[Test]
    public function freetextIsResolvedAndIntersectedLikeAnyOtherCriterion(): void
    {
        $uids = $this->createService([], ['solar' => [20, 99]])->resolve(
            [new Token('doktype', ['1'], 'doktype:1'), new Token(Token::FREETEXT, ['solar'], 'solar')],
            $this->createContext(),
        );

        self::assertSame([20], $uids);
    }

    #[Test]
    public function siteScopePostFiltersTheResult(): void
    {
        $uids = $this->createService(['main' => [20, 30]])->resolve(
            [new Token('doktype', ['1'], 'doktype:1')],
            $this->createContext('main'),
        );

        self::assertSame([20, 30], $uids);
    }

    #[Test]
    public function pageScopePostFiltersTheResultByRootline(): void
    {
        $pidMap = [2 => 1, 10 => 2, 20 => 1, 30 => 1, 40 => 1];
        $uids = $this->createService([], [], $pidMap)->resolve(
            [new Token('doktype', ['1'], 'doktype:1'), new Token('under', ['2'], 'under:2')],
            $this->createContext(),
        );

        self::assertSame([10], $uids);
    }

    /**
     * Neither FacetInterface nor FilterOptionInterface requires a facet to
     * return unique UIDs (every built-in one already does: pages-table queries
     * select the primary key, record-table lookups use ->distinct()) - a
     * third-party facet that does not would otherwise inflate count() past
     * PageTreeFilterListener's own, separately deduplicated result.
     */
    #[Test]
    public function duplicateUidsFromAFacetAreNormalizedBeforeCounting(): void
    {
        $service = $this->createService([], [], [], [10, 10, 20]);
        $tokens = [new Token('doktype', ['1'], 'doktype:1')];
        $context = $this->createContext();

        self::assertSame([10, 20], $service->resolve($tokens, $context));
        self::assertSame(['count' => 2, 'truncated' => false], $service->count($tokens, $context));
    }

    #[Test]
    public function aResultAboveTheCeilingIsCutToIt(): void
    {
        $result = $this->createService([], [], [], range(1, 30001))->resolveWithinLimit(
            [new Token('doktype', ['1'], 'doktype:1')],
            $this->createContext(),
        );

        self::assertNotNull($result);
        self::assertCount(30000, $result['uids']);
        self::assertTrue($result['truncated']);
    }

    #[Test]
    public function theCutKeepsTheLowestUidsWhateverOrderTheFacetReturnedThem(): void
    {
        $result = $this->createService([], [], [], array_reverse(range(1, 30001)))->resolveWithinLimit(
            [new Token('doktype', ['1'], 'doktype:1')],
            $this->createContext(),
        );

        self::assertNotNull($result);
        self::assertSame(1, $result['uids'][0]);
        self::assertSame(30000, $result['uids'][29999]);
    }

    #[Test]
    public function aResultAtTheCeilingIsNotTruncated(): void
    {
        $result = $this->createService([], [], [], range(1, 30000))->resolveWithinLimit(
            [new Token('doktype', ['1'], 'doktype:1')],
            $this->createContext(),
        );

        self::assertNotNull($result);
        self::assertCount(30000, $result['uids']);
        self::assertFalse($result['truncated']);
    }

    #[Test]
    public function theCeilingIsHalvedInAWorkspace(): void
    {
        // The core binds the list twice when a workspace is active.
        $service = $this->createService([], [], [], range(1, 15001));
        $tokens = [new Token('doktype', ['1'], 'doktype:1')];

        $inWorkspace = $service->resolveWithinLimit($tokens, $this->createContext(null, 1));
        $live = $service->resolveWithinLimit($tokens, $this->createContext());

        self::assertNotNull($inWorkspace);
        self::assertCount(15000, $inWorkspace['uids']);
        self::assertTrue($inWorkspace['truncated']);
        self::assertNotNull($live);
        self::assertFalse($live['truncated']);
    }

    #[Test]
    public function countReportsTheCeilingAndThatTheResultWasCut(): void
    {
        $count = $this->createService([], [], [], range(1, 30001))->count(
            [new Token('doktype', ['1'], 'doktype:1')],
            $this->createContext(),
        );

        self::assertSame(['count' => 30000, 'truncated' => true], $count);
    }

    #[Test]
    public function resolutionStopsAtTheFirstCriterionWithoutAnyMatch(): void
    {
        // Every further criterion would be ANDed with an empty set.
        $queryHelper = $this->createMock(ContentQueryHelper::class);
        $queryHelper->expects(self::once())->method('getMatchingPageUids')->with('nothing')->willReturn([]);

        $uids = $this->createService([], [], [], [10, 20, 30, 40], $queryHelper)->resolve(
            [new Token(Token::FREETEXT, ['nothing'], 'nothing'), new Token(Token::FREETEXT, ['other'], 'other')],
            $this->createContext(),
        );

        self::assertSame([], $uids);
    }

    #[Test]
    public function onlyTheFirstTwentyFiveCriteriaOfAPhraseAreResolved(): void
    {
        $queryHelper = $this->createMock(ContentQueryHelper::class);
        $queryHelper->expects(self::exactly(25))->method('getMatchingPageUids')->willReturn([10, 20]);
        $tokens = array_map(
            static fn (int $number): Token => new Token(Token::FREETEXT, ['word'.$number], 'word'.$number),
            range(1, 30),
        );

        $uids = $this->createService([], [], [], [10, 20, 30, 40], $queryHelper)->resolve($tokens, $this->createContext());

        self::assertSame([10, 20], $uids);
    }

    #[Test]
    public function unknownTokensDoNotCountTowardsTheCriteriaCap(): void
    {
        $queryHelper = $this->createMock(ContentQueryHelper::class);
        $queryHelper->expects(self::once())->method('getMatchingPageUids')->with('solar')->willReturn([10]);
        $tokens = array_map(
            static fn (int $number): Token => new Token('bogus', [(string) $number], 'bogus:'.$number),
            range(1, 30),
        );
        $tokens[] = new Token(Token::FREETEXT, ['solar'], 'solar');

        $uids = $this->createService([], [], [], [10, 20, 30, 40], $queryHelper)->resolve($tokens, $this->createContext());

        self::assertSame([10], $uids);
    }

    /**
     * @param array<string, list<int>> $siteMap
     * @param array<string, list<int>> $freetextUids
     * @param array<int, int>          $pidMap
     * @param list<int>                $doktypeUids
     */
    private function createService(array $siteMap = [], array $freetextUids = [], array $pidMap = [], array $doktypeUids = [10, 20, 30, 40], ?ContentQueryHelper $queryHelper = null): FilterResolutionService
    {
        // Auto-generate pidMap from siteMap when not explicitly provided
        if ([] === $pidMap && [] !== $siteMap) {
            $identifierToRoot = [];
            $root = 0;
            foreach (array_keys($siteMap) as $identifier) {
                $identifierToRoot[$identifier] = ++$root;
            }

            foreach ($siteMap as $identifier => $uids) {
                $siteRoot = $identifierToRoot[$identifier];
                foreach ($uids as $uid) {
                    $pidMap[$uid] = $siteRoot;
                }
            }
        }

        $doktypeTab = new StubFacet('doktype', ['doktype'], ['doktype:1' => $doktypeUids]);
        $stateTab = new StubFacet('state', ['is'], ['is:empty' => [20, 40, 50], 'is:hidden' => [30]]);

        $extensionConfigurationStub = self::createStub(ExtensionConfiguration::class);
        $extensionConfigurationStub->method('get')->willReturn('');
        $registry = new FacetRegistry(
            new CollectingEventDispatcher([[$doktypeTab, 70], [$stateTab, 60]]),
            $extensionConfigurationStub,
        );

        if (null === $queryHelper) {
            $queryHelper = self::createStub(ContentQueryHelper::class);
            $queryHelper->method('getMatchingPageUids')->willReturnCallback(
                static fn (string $needle): array => $freetextUids[$needle] ?? [],
            );
        }

        $ancestry = self::createStub(PageAncestryService::class);
        $ancestry->method('buildPidMap')->willReturn($pidMap);

        return new FilterResolutionService(
            $registry,
            new SiteScopeService($this->createSiteFinder($siteMap), $ancestry),
            new PageSubtreeScopeService($ancestry),
            $queryHelper,
        );
    }

    /**
     * @param array<string, list<int>> $siteMap identifier => page uids (first uid's site root = ordinal)
     */
    private function createSiteFinder(array $siteMap): SiteFinder
    {
        $identifierToRoot = [];
        $root = 0;
        foreach (array_keys($siteMap) as $identifier) {
            $identifierToRoot[$identifier] = ++$root;
        }

        $siteFinder = self::createStub(SiteFinder::class);
        $siteFinder->method('getSiteByIdentifier')->willReturnCallback(
            static function (string $identifier) use ($identifierToRoot): Site {
                if (!isset($identifierToRoot[$identifier])) {
                    throw new SiteNotFoundException('', 1755000001);
                }

                $site = self::createStub(Site::class);
                $site->method('getRootPageId')->willReturn($identifierToRoot[$identifier]);

                return $site;
            },
        );
        $siteFinder->method('getAllSites')->willReturn(array_map(
            static function (int $rootPageId): Site {
                $site = self::createStub(Site::class);
                $site->method('getRootPageId')->willReturn($rootPageId);

                return $site;
            },
            array_values($identifierToRoot),
        ));

        return $siteFinder;
    }

    private function createContext(?string $siteIdentifier = null, int $workspaceId = 0): FilterContext
    {
        $backendUser = self::createStub(BackendUserAuthentication::class);
        $backendUser->method('getTSConfig')->willReturn([]);
        $backendUser->method('isAdmin')->willReturn(true);
        $backendUser->workspace = $workspaceId;

        return new FilterContext($backendUser, $workspaceId, $siteIdentifier);
    }
}
