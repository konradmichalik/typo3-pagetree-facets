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

namespace KonradMichalik\PagetreeFacets\Tests\Functional\EventListener;

use KonradMichalik\PagetreeFacets\EventListener\PageTreeFilterListener;
use PHPUnit\Framework\Attributes\Test;
use Psr\EventDispatcher\EventDispatcherInterface;
use TYPO3\CMS\Backend\Tree\Repository\{BeforePageTreeIsFilteredEvent, PageTreeFilter};
use TYPO3\CMS\Core\Database\ConnectionPool;
use TYPO3\CMS\Core\Database\Query\Expression\CompositeExpression;
use TYPO3\CMS\Core\EventDispatcher\ListenerProvider;
use TYPO3\CMS\Core\Information\Typo3Version;
use TYPO3\TestingFramework\Core\Functional\FunctionalTestCase;

use function is_array;

/**
 * PageTreeFilterListenerOrderTest.
 *
 * The core appends the default-language parents of matching translations to
 * $searchUids in its own listener. Ours overwrites $searchUids, so it has to run
 * after that listener, which only holds when the order is declared and not left
 * to the registration order. Fixture tree: Root(1) > Standard page(2),
 * Root(1) > Folder(3) with a translation (4) titled like the phrase.
 *
 * @author Konrad Michalik <hej@konradmichalik.dev>
 */
final class PageTreeFilterListenerOrderTest extends FunctionalTestCase
{
    protected array $testExtensionsToLoad = [
        'konradmichalik/typo3-pagetree-facets',
    ];

    public static function setUpBeforeClass(): void
    {
        parent::setUpBeforeClass();

        if ((new Typo3Version())->getMajorVersion() < 14) {
            self::markTestSkipped('BeforePageTreeIsFilteredEvent is a TYPO3 v14 API.');
        }
    }

    protected function setUp(): void
    {
        parent::setUp();
        $this->importCSVDataSet(__DIR__.'/../Fixtures/PageTreeFilterTranslatedPages.csv');
        $this->importCSVDataSet(__DIR__.'/../Fixtures/be_users.csv');
        $backendUser = $this->setUpBackendUser(1);
        // The core listener only appends parents while this preference is on.
        $backendUser->uc['pageTree_searchInTranslatedPages'] = true;
        $GLOBALS['BE_USER'] = $backendUser;
    }

    protected function tearDown(): void
    {
        unset($GLOBALS['BE_USER']);
        parent::tearDown();
    }

    #[Test]
    public function theListenerRunsAfterTheCoreTranslatedPagesFilter(): void
    {
        $order = [];
        foreach ($this->get(ListenerProvider::class)->getListenersForEvent($this->createEvent('doktype:1')) as $listener) {
            $order[] = is_array($listener) ? $listener[0]::class.'::'.$listener[1] : $listener::class;
        }

        $coreFilter = array_search(PageTreeFilter::class.'::addTranslatedPagesFilter', $order, true);
        $ours = array_search(PageTreeFilterListener::class, $order, true);

        self::assertIsInt($coreFilter);
        self::assertIsInt($ours);
        self::assertGreaterThan($coreFilter, $ours);
    }

    #[Test]
    public function aTranslationMatchingThePhraseDoesNotWidenTheFacetResult(): void
    {
        $event = $this->createEvent('doktype:1');

        $this->get(EventDispatcherInterface::class)->dispatch($event);

        self::assertEqualsCanonicalizing([1, 2], $event->searchUids);
    }

    private function createEvent(string $phrase): BeforePageTreeIsFilteredEvent
    {
        return new BeforePageTreeIsFilteredEvent(
            CompositeExpression::or(),
            [],
            $phrase,
            $this->get(ConnectionPool::class)->getQueryBuilderForTable('pages'),
        );
    }
}
