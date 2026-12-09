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

namespace KonradMichalik\PagetreeFacets\Tests\Functional\Tab;

use KonradMichalik\PagetreeFacets\Service\ContentQueryHelper;
use KonradMichalik\PagetreeFacets\Tab\{ActivityTab, DoktypeTab, PageStateTab};
use PHPUnit\Framework\Attributes\Test;

/**
 * DefaultLanguageOnlyTest.
 *
 * The filtered tree only renders default-language pages, so a translation row
 * must never be part of a resolved set. It would inflate the live count and the
 * uid IN (...) list without ever showing up. Fixture: Root(1) > Solar(2, hidden)
 * with two hidden translations (3, 4) that carry their own titles.
 *
 * @author Konrad Michalik <hej@konradmichalik.dev>
 */
final class DefaultLanguageOnlyTest extends AbstractTabTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->importCSVDataSet(__DIR__.'/../Fixtures/DefaultLanguageOnly.csv');
    }

    #[Test]
    public function aPagesFlagCountsTheDefaultLanguagePageOnce(): void
    {
        self::assertSame([2], $this->resolve($this->get(PageStateTab::class), 'is:hidden'));
    }

    #[Test]
    public function aPagesFieldTabLeavesTranslationRowsOut(): void
    {
        self::assertSame([1, 2], $this->resolve($this->get(DoktypeTab::class), 'doktype:1'));
    }

    #[Test]
    public function freetextFindsTheDefaultLanguageTitleOnly(): void
    {
        $helper = $this->get(ContentQueryHelper::class);

        self::assertSame([2], $helper->getMatchingPageUids('Solar', $this->createContext()));
        // Documented behaviour until a hit in a translation is mapped to its
        // l10n_parent: the translated title alone does not surface a page.
        self::assertSame([], $helper->getMatchingPageUids('Sonnenpark', $this->createContext()));
    }

    #[Test]
    public function recordsOfThePagesTableAreCountedForDefaultLanguagePagesOnly(): void
    {
        $helper = $this->get(ContentQueryHelper::class);

        self::assertSame([2], $helper->getPageUidsWithRecords('pages', $this->createContext(), 'hidden = 1'));
        // The caller's own OR must not outrank the language restriction.
        self::assertSame([2], $helper->getPageUidsWithRecords('pages', $this->createContext(), "hidden = 1 OR title = 'Solcelle'"));
    }

    #[Test]
    public function aHistoryEntryOfATranslationDoesNotCountAsAPageEdit(): void
    {
        self::assertSame([2], $this->resolve($this->get(ActivityTab::class), 'by:1'));
    }
}
