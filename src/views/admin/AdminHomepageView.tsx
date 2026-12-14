import React, { useEffect, useState, useMemo } from 'react';
import { AdminLayout } from './AdminLayout';
import { useAuth } from '../../lib/auth';
import type { Anime } from '../../types/anime';
import type {
  CmsHomepageSection,
  HomepageLayout,
  HomepageContentSource,
  CmsSiteSettings,
} from '../../types/cms';
import {
  getCmsHomepageSections,
  saveCmsHomepageSections,
  getCmsSiteSettings,
  saveCmsSiteSettings,
  logAdminActivity,
} from '../../lib/firestore/cms';
import { getAllAnimes, updateAnime, cleanAnimeTitle } from '../../lib/firestore/anime';
import {
  AdminPageHeader,
  AdminSelect,
  AdminStatusBadge,
  AdminStickySaveBar,
  AdminSkeleton,
  AdminEmptyState,
} from '../../components/admin';
import {
  MoveUp,
  MoveDown,
  Sparkles,
  Layers,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Crown,
  Search,
  Plus,
  X,
  Check,
} from 'lucide-react';

interface AdminHomepageViewProps {
  navigate: (path: string) => void;
  onShowMessage: (msg: string) => void;
}

export const AdminHomepageView: React.FC<AdminHomepageViewProps> = ({
  navigate,
  onShowMessage,
}) => {
  const { user } = useAuth();
  const [sections, setSections] = useState<CmsHomepageSection[]>([]);
  const [allAnimes, setAllAnimes] = useState<Anime[]>([]);
  const [siteSettings, setSiteSettings] = useState<CmsSiteSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [expandedSectionIdx, setExpandedSectionIdx] = useState<number | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');

  const getAnimeKey = (anime: Anime): string => (anime.id || anime.slug || '').trim();

  const findAnimeByKey = (key: string, catalog: Anime[]): Anime | undefined =>
    catalog.find((a) => a.id === key || a.slug === key);

  const loadData = async () => {
    try {
      setLoading(true);
      const [secList, settings, animeList] = await Promise.all([
        getCmsHomepageSections(),
        getCmsSiteSettings(),
        getAllAnimes().catch(() => [] as Anime[]),
      ]);

      const validAnimes = animeList.filter((a) => Boolean(a && (a.id || a.slug)));

      // Hydrate Classic Anime section with any anime flagged isClassic/classic
      const hydratedSections = secList.map((sec) => {
        if (sec.contentSource === 'classic' || sec.key === 'classic_anime') {
          const orderedKeys: string[] = [];
          const seenAnimeKeys = new Set<string>();

          const rawIds = Array.isArray(sec.manualAnimeIds) ? sec.manualAnimeIds : [];
          for (const rawKey of rawIds) {
            const matched = findAnimeByKey(rawKey, validAnimes);
            const canonical = matched ? getAnimeKey(matched) : rawKey;
            if (canonical && !seenAnimeKeys.has(canonical)) {
              seenAnimeKeys.add(canonical);
              orderedKeys.push(canonical);
            }
          }

          for (const anime of validAnimes) {
            if (anime.classic || anime.isClassic) {
              const canonical = getAnimeKey(anime);
              if (canonical && !seenAnimeKeys.has(canonical)) {
                seenAnimeKeys.add(canonical);
                orderedKeys.push(canonical);
              }
            }
          }

          return { ...sec, manualAnimeIds: orderedKeys };
        }
        return sec;
      });

      setAllAnimes(validAnimes);
      setSections(hydratedSections);
      setSiteSettings(settings);
      setIsDirty(false);

      if (typeof window !== 'undefined') {
        const expandParam = new URLSearchParams(window.location.search).get('expand');
        if (expandParam === 'classic') {
          const classicIdx = hydratedSections.findIndex(
            (s) => s.contentSource === 'classic' || s.key === 'classic_anime'
          );
          if (classicIdx >= 0) {
            setExpandedSectionIdx(classicIdx);
          }
        }
      }
    } catch (err) {
      console.error('Failed to load homepage config:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredCatalog = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    const sorted = [...allAnimes].sort((a, b) =>
      cleanAnimeTitle(a.title).localeCompare(cleanAnimeTitle(b.title))
    );
    if (!q) return sorted;
    return sorted.filter(
      (a) =>
        (a.title || '').toLowerCase().includes(q) ||
        (a.slug || '').toLowerCase().includes(q) ||
        (a.japaneseTitle || '').toLowerCase().includes(q)
    );
  }, [allAnimes, pickerSearch]);

  const handleMove = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= sections.length) return;

    const newSections = [...sections];
    const [moved] = newSections.splice(index, 1);
    newSections.splice(targetIndex, 0, moved);

    const updated = newSections.map((sec, i) => ({ ...sec, displayOrder: i + 1 }));
    setSections(updated);
    if (expandedSectionIdx === index) {
      setExpandedSectionIdx(targetIndex);
    } else if (expandedSectionIdx === targetIndex) {
      setExpandedSectionIdx(index);
    }
    setIsDirty(true);
  };

  const handleToggleEnable = (index: number) => {
    const newSections = [...sections];
    newSections[index] = { ...newSections[index], enabled: !newSections[index].enabled };
    setSections(newSections);
    setIsDirty(true);
  };

  const handleChangeField = (index: number, field: keyof CmsHomepageSection, value: any) => {
    const newSections = [...sections];
    newSections[index] = { ...newSections[index], [field]: value };
    setSections(newSections);
    setIsDirty(true);
  };

  const handleToggleManualAnime = (sectionIndex: number, anime: Anime) => {
    const key = getAnimeKey(anime);
    if (!key) return;
    const current = Array.isArray(sections[sectionIndex]?.manualAnimeIds)
      ? [...(sections[sectionIndex].manualAnimeIds as string[])]
      : [];
    const exists = current.some((id) => id === anime.id || id === anime.slug);
    const updated = exists
      ? current.filter((id) => id !== anime.id && id !== anime.slug)
      : [...current, key];
    handleChangeField(sectionIndex, 'manualAnimeIds', updated);
  };

  const handleMoveManualAnime = (
    sectionIndex: number,
    itemIndex: number,
    direction: 'up' | 'down'
  ) => {
    const current = Array.isArray(sections[sectionIndex]?.manualAnimeIds)
      ? [...(sections[sectionIndex].manualAnimeIds as string[])]
      : [];
    const targetIndex = direction === 'up' ? itemIndex - 1 : itemIndex + 1;
    if (targetIndex < 0 || targetIndex >= current.length) return;
    const [moved] = current.splice(itemIndex, 1);
    current.splice(targetIndex, 0, moved);
    handleChangeField(sectionIndex, 'manualAnimeIds', current);
  };

  const handleRemoveManualAnime = (sectionIndex: number, keyToRemove: string) => {
    const matched = findAnimeByKey(keyToRemove, allAnimes);
    const current = Array.isArray(sections[sectionIndex]?.manualAnimeIds)
      ? [...(sections[sectionIndex].manualAnimeIds as string[])]
      : [];
    const updated = current.filter(
      (id) =>
        id !== keyToRemove &&
        (!matched || (id !== matched.id && id !== matched.slug))
    );
    handleChangeField(sectionIndex, 'manualAnimeIds', updated);
  };

  const handleSaveAll = async () => {
    try {
      setSaving(true);
      await saveCmsHomepageSections(sections);
      if (siteSettings) {
        await saveCmsSiteSettings(siteSettings);
      }

      // Sync classic/isClassic flags on anime documents with the Classic Anime section selection
      const classicSection = sections.find(
        (s) => s.contentSource === 'classic' || s.key === 'classic_anime'
      );
      if (classicSection && allAnimes.length > 0) {
        const selectedKeys = new Set(classicSection.manualAnimeIds || []);
        const syncTasks: Promise<void>[] = [];

        for (const anime of allAnimes) {
          const animeDocId = anime.id || anime.slug;
          if (!animeDocId) continue;
          const isNowClassic =
            (anime.id ? selectedKeys.has(anime.id) : false) ||
            (anime.slug ? selectedKeys.has(anime.slug) : false);
          const wasClassic = Boolean(anime.classic || anime.isClassic);
          if (isNowClassic !== wasClassic) {
            syncTasks.push(
              updateAnime(animeDocId, {
                classic: isNowClassic,
                isClassic: isNowClassic,
              })
            );
          }
        }

        if (syncTasks.length > 0) {
          await Promise.allSettled(syncTasks);
        }
      }

      await logAdminActivity(
        user?.uid || '',
        user?.email || '',
        'Updated Homepage Sections & Layout',
        'HomepageCMS',
        'homepage-layout',
        `Updated ${sections.length} homepage sections`
      );

      onShowMessage('Homepage layout and Classic Anime selection saved!');
      setIsDirty(false);
      await loadData();
    } catch (err: any) {
      onShowMessage(`Error saving homepage layout: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const sourceLabels: Record<HomepageContentSource, string> = {
    featured: 'Featured Anime',
    trending: 'Trending Anime',
    classic: 'Classic Anime (Admin Selected)',
    top_10: 'Top 10 (Today / Week / Month)',
    movies: 'Movies',
    popular: 'Popular Anime',
    latest_episodes: 'Latest Released Episodes',
    ongoing: 'Currently Airing Series',
    upcoming: 'Upcoming Releases',
    completed: 'Completed Anime',
    recommended: 'Recommended Picks',
    recently_added: 'Recently Added',
    top_rated: 'Top Rated Anime',
    seasonal: 'Seasonal Anime',
    genres: 'By Genre Showcase',
    manual: 'Manual Selection',
  };

  return (
    <AdminLayout currentTab="homepage" navigate={navigate} onShowMessage={onShowMessage}>
      <div className="space-y-6 min-w-0 pb-24">
        {/* Page Header (Save is in the Sticky Save Bar) */}
        <AdminPageHeader
          title="Homepage Sections & Layout"
          description="Arrange homepage sections, pick exact Classic Anime titles, and configure discovery"
        />

        {/* Discovery Algorithms Configuration */}
        {siteSettings && (
          <div className="bg-[#0B1324] border border-white/10 rounded-[12px] p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#1E88FF]" />
              <h2 className="text-sm font-semibold text-white">
                Discovery Algorithms Configuration
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <AdminSelect
                  label="Trending Anime Calculation"
                  value={siteSettings.trendingMode || 'auto'}
                  onChange={(val) => {
                    setSiteSettings({
                      ...siteSettings,
                      trendingMode: val as 'auto' | 'manual',
                    });
                    setIsDirty(true);
                  }}
                  options={[
                    { value: 'auto', label: 'Automatic (Views & Recency Formula)' },
                    { value: 'manual', label: 'Manual (Admin Trending Flag Only)' },
                  ]}
                  sheetTitle="Trending Mode"
                />
              </div>

              <div>
                <AdminSelect
                  label="Popular Anime Calculation"
                  value={siteSettings.popularMode || 'auto'}
                  onChange={(val) => {
                    setSiteSettings({
                      ...siteSettings,
                      popularMode: val as 'auto' | 'manual',
                    });
                    setIsDirty(true);
                  }}
                  options={[
                    { value: 'auto', label: 'Automatic (Rating Score Ranking)' },
                    { value: 'manual', label: 'Manual (Admin Popular Flag Only)' },
                  ]}
                  sheetTitle="Popular Mode"
                />
              </div>
            </div>
          </div>
        )}

        {/* Reorderable Section Stack */}
        <div className="bg-[#0B1324] border border-white/10 rounded-[12px] overflow-hidden">
          <div className="p-4 border-b border-white/10 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#1E88FF]" />
              <h3 className="text-sm font-semibold text-white">
                Homepage Sections Stack (Top to Bottom)
              </h3>
            </div>
            <span className="text-xs text-[#94A3B8]">
              {sections.filter((s) => s.enabled).length} of {sections.length} sections active
            </span>
          </div>

          {loading ? (
            <div className="p-4 space-y-3">
              <AdminSkeleton variant="text" count={6} />
            </div>
          ) : sections.length === 0 ? (
            <div className="p-8">
              <AdminEmptyState title="No homepage sections configured" />
            </div>
          ) : (
            <div className="divide-y divide-white/5">
              {sections.map((section, index) => {
                const isExpanded = expandedSectionIdx === index;
                const isCuratedSection =
                  section.contentSource === 'classic' || section.contentSource === 'manual';
                const selectedKeys = Array.isArray(section.manualAnimeIds)
                  ? section.manualAnimeIds
                  : [];

                return (
                  <div
                    key={section.id || section.key}
                    className="p-3 sm:p-4 space-y-3 hover:bg-white/[0.01] transition-colors"
                  >
                    {/* Main Row */}
                    <div className="flex items-center justify-between gap-3">
                      {/* Left: Reorder buttons + Order # + Title + Source badge */}
                      <div className="flex items-center gap-2.5 flex-1 min-w-0">
                        <div className="flex flex-col gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => handleMove(index, 'up')}
                            className="p-1 rounded hover:bg-white/10 text-[#94A3B8] hover:text-white disabled:opacity-20 cursor-pointer"
                            title="Move Up"
                          >
                            <MoveUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={index === sections.length - 1}
                            onClick={() => handleMove(index, 'down')}
                            className="p-1 rounded hover:bg-white/10 text-[#94A3B8] hover:text-white disabled:opacity-20 cursor-pointer"
                            title="Move Down"
                          >
                            <MoveDown className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <span className="w-6 text-center font-mono font-bold text-xs text-[#94A3B8] shrink-0">
                          #{index + 1}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            {section.contentSource === 'classic' && (
                              <Crown className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                            )}
                            <span className="text-sm font-semibold text-white truncate">
                              {section.title}
                            </span>
                            <span className="text-[11px] px-2 py-0.5 rounded-[6px] bg-white/5 text-[#94A3B8] border border-white/10 shrink-0 hidden sm:inline">
                              {sourceLabels[section.contentSource] || section.contentSource}
                            </span>
                          </div>
                          {section.subtitle && (
                            <p className="text-xs text-[#94A3B8] truncate mt-0.5">
                              {section.subtitle}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Right: Quick Manage Titles button (for classic/manual) + Toggle + Expand chevron */}
                      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                        {isCuratedSection && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSectionIdx((cur) => (cur === index ? null : index))
                            }
                            className="h-8 px-2.5 rounded-[6px] bg-[#1E88FF]/15 hover:bg-[#1E88FF]/25 border border-[#1E88FF]/40 text-[#60A5FA] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>
                              {selectedKeys.length > 0
                                ? `${selectedKeys.length} Titles`
                                : 'Pick Titles'}
                            </span>
                          </button>
                        )}

                        <AdminStatusBadge
                          status={section.enabled ? 'live' : 'draft'}
                          className="shrink-0 hidden sm:inline-flex"
                        />

                        <button
                          type="button"
                          onClick={() => handleToggleEnable(index)}
                          className="w-8 h-8 rounded-[6px] hover:bg-white/10 text-[#94A3B8] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                          title={section.enabled ? 'Disable section' : 'Enable section'}
                        >
                          {section.enabled ? (
                            <Eye className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <EyeOff className="w-4 h-4 text-[#64748B]" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSectionIdx((cur) => (cur === index ? null : index))
                          }
                          className="w-8 h-8 rounded-[6px] hover:bg-white/10 text-[#94A3B8] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                          title={isExpanded ? 'Collapse config' : 'Expand config'}
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Expandable Configuration Drawer */}
                    {isExpanded && (
                      <div className="pt-3 border-t border-white/5 grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#101A30]/50 p-3.5 rounded-[10px]">
                        <div>
                          <label className="block text-xs font-semibold text-white mb-1.5">
                            Section Title
                          </label>
                          <input
                            type="text"
                            value={section.title}
                            onChange={(e) => handleChangeField(index, 'title', e.target.value)}
                            className="w-full h-10 bg-[#0B1324] border border-white/10 focus:border-[#1E88FF] rounded-[8px] px-3 text-xs text-white outline-none"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-white mb-1.5">
                            Subtitle / Description
                          </label>
                          <input
                            type="text"
                            value={section.subtitle || ''}
                            onChange={(e) => handleChangeField(index, 'subtitle', e.target.value)}
                            placeholder="Optional subtitle..."
                            className="w-full h-10 bg-[#0B1324] border border-white/10 focus:border-[#1E88FF] rounded-[8px] px-3 text-xs text-white outline-none"
                          />
                        </div>

                        <div>
                          <AdminSelect
                            label="Content Source"
                            value={section.contentSource}
                            onChange={(val) =>
                              handleChangeField(
                                index,
                                'contentSource',
                                val as HomepageContentSource
                              )
                            }
                            options={[
                              { value: 'featured', label: 'Featured Anime' },
                              { value: 'classic', label: 'Classic Anime (Admin Selected)' },
                              { value: 'ongoing', label: 'Currently Airing Series' },
                              { value: 'top_10', label: 'Top 10 (Today / Week / Month)' },
                              { value: 'trending', label: 'Trending Anime' },
                              { value: 'latest_episodes', label: 'Latest Released Episodes' },
                              { value: 'popular', label: 'Popular Anime' },
                              { value: 'movies', label: 'Movies' },
                              { value: 'recently_added', label: 'Recently Added' },
                              { value: 'upcoming', label: 'Upcoming Releases' },
                              { value: 'completed', label: 'Completed Anime' },
                              { value: 'recommended', label: 'Recommended Picks' },
                              { value: 'manual', label: 'Manual Selection' },
                            ]}
                            sheetTitle="Source"
                          />
                        </div>

                        <div>
                          <AdminSelect
                            label="Layout"
                            value={section.layout}
                            onChange={(val) =>
                              handleChangeField(index, 'layout', val as HomepageLayout)
                            }
                            options={[
                              { value: 'carousel', label: 'Horizontal Carousel' },
                              { value: 'grid', label: 'Responsive Grid' },
                              { value: 'ranked', label: 'Ranked Leaderboard Cards' },
                              { value: 'slider', label: 'Spotlight Slider' },
                            ]}
                            sheetTitle="Display Layout"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-white mb-1.5">
                            Max Items
                          </label>
                          <input
                            type="number"
                            min="1"
                            max="50"
                            value={section.maxItems || 10}
                            onChange={(e) =>
                              handleChangeField(
                                index,
                                'maxItems',
                                parseInt(e.target.value, 10) || 10
                              )
                            }
                            className="w-full h-10 bg-[#0B1324] border border-white/10 focus:border-[#1E88FF] rounded-[8px] px-3 text-xs text-white outline-none font-mono"
                          />
                        </div>

                        {/* Curated Anime Picker for Classic Anime / Manual sections */}
                        {isCuratedSection && (
                          <div className="sm:col-span-3 pt-3 mt-1 border-t border-white/10 space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div>
                                <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                                  <Crown className="w-3.5 h-3.5 text-[#F59E0B]" />
                                  <span>
                                    Selected Anime Titles ({selectedKeys.length})
                                  </span>
                                </h4>
                                <p className="text-[11px] text-[#94A3B8] mt-0.5">
                                  Only the anime titles selected below will appear in this category on the homepage.
                                </p>
                              </div>
                            </div>

                            {/* Selected Titles Order List */}
                            {selectedKeys.length === 0 ? (
                              <div className="p-3.5 rounded-[8px] bg-[#0B1324] border border-dashed border-white/15 text-xs text-[#94A3B8]">
                                No anime selected yet. Search and pick titles below (e.g., Naruto, One Piece, Jujutsu Kaisen, Demon Slayer, Re:Zero).
                              </div>
                            ) : (
                              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                                {selectedKeys.map((key, itemIdx) => {
                                  const anime = findAnimeByKey(key, allAnimes);
                                  const displayTitle = anime
                                    ? cleanAnimeTitle(anime.title)
                                    : key;

                                  return (
                                    <div
                                      key={`${key}-${itemIdx}`}
                                      className="flex items-center justify-between gap-2.5 p-2 rounded-[8px] bg-[#0B1324] border border-white/10"
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                        <span className="w-5 text-center text-[11px] font-mono text-[#64748B] shrink-0">
                                          {itemIdx + 1}
                                        </span>
                                        {anime?.poster ? (
                                          <img
                                            src={anime.poster}
                                            alt={displayTitle}
                                            className="w-8 h-11 rounded object-cover border border-white/10 shrink-0"
                                            referrerPolicy="no-referrer"
                                          />
                                        ) : (
                                          <div className="w-8 h-11 rounded bg-[#101A30] border border-white/10 shrink-0" />
                                        )}
                                        <div className="min-w-0 flex-1">
                                          <p className="text-xs font-semibold text-white truncate">
                                            {displayTitle}
                                          </p>
                                          <p className="text-[11px] text-[#94A3B8] truncate">
                                            {anime
                                              ? `${anime.status || 'Anime'}${anime.year ? ` · ${anime.year}` : ''}${anime.seasonsList?.length ? ` · ${anime.seasonsList.length} Seasons` : ''}`
                                              : 'Saved anime ID'}
                                          </p>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          type="button"
                                          disabled={itemIdx === 0}
                                          onClick={() =>
                                            handleMoveManualAnime(index, itemIdx, 'up')
                                          }
                                          className="p-1.5 rounded hover:bg-white/10 text-[#94A3B8] hover:text-white disabled:opacity-25 cursor-pointer"
                                          title="Move up"
                                        >
                                          <MoveUp className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={itemIdx === selectedKeys.length - 1}
                                          onClick={() =>
                                            handleMoveManualAnime(index, itemIdx, 'down')
                                          }
                                          className="p-1.5 rounded hover:bg-white/10 text-[#94A3B8] hover:text-white disabled:opacity-25 cursor-pointer"
                                          title="Move down"
                                        >
                                          <MoveDown className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveManualAnime(index, key)}
                                          className="p-1.5 rounded hover:bg-red-500/15 text-[#94A3B8] hover:text-red-400 cursor-pointer"
                                          title="Remove from category"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Search & Add from Catalog */}
                            <div className="space-y-2 pt-1">
                              <div className="relative">
                                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                  type="text"
                                  value={pickerSearch}
                                  onChange={(e) => setPickerSearch(e.target.value)}
                                  placeholder="Search anime to add (Naruto, One Piece, JJK, Demon Slayer, Re:Zero...)"
                                  className="w-full h-9 pl-9 pr-8 bg-[#0B1324] border border-white/10 focus:border-[#1E88FF] rounded-[8px] text-xs text-white placeholder-[#64748B] outline-none"
                                />
                                {pickerSearch && (
                                  <button
                                    type="button"
                                    onClick={() => setPickerSearch('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-white cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              <div className="max-h-56 overflow-y-auto rounded-[8px] bg-[#050A14]/70 border border-white/10 divide-y divide-white/5">
                                {filteredCatalog.length === 0 ? (
                                  <div className="p-4 text-center text-xs text-[#94A3B8]">
                                    No matching anime found in your catalog.
                                  </div>
                                ) : (
                                  filteredCatalog.slice(0, 50).map((anime) => {
                                    const isSelected = selectedKeys.some(
                                      (id) => id === anime.id || id === anime.slug
                                    );
                                    const cleanTitle = cleanAnimeTitle(anime.title);

                                    return (
                                      <button
                                        key={getAnimeKey(anime)}
                                        type="button"
                                        onClick={() => handleToggleManualAnime(index, anime)}
                                        className={`w-full flex items-center justify-between gap-2.5 p-2 text-left transition-colors cursor-pointer ${
                                          isSelected
                                            ? 'bg-[#1E88FF]/10 hover:bg-[#1E88FF]/15'
                                            : 'hover:bg-white/[0.03]'
                                        }`}
                                      >
                                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                          {anime.poster ? (
                                            <img
                                              src={anime.poster}
                                              alt={cleanTitle}
                                              className="w-7 h-10 rounded object-cover border border-white/10 shrink-0"
                                              referrerPolicy="no-referrer"
                                            />
                                          ) : (
                                            <div className="w-7 h-10 rounded bg-[#101A30] border border-white/10 shrink-0" />
                                          )}
                                          <div className="min-w-0 flex-1">
                                            <p className="text-xs font-medium text-white truncate">
                                              {cleanTitle}
                                            </p>
                                            <p className="text-[11px] text-[#94A3B8] truncate">
                                              {anime.year || 'N/A'} · {anime.status || 'ongoing'}
                                              {anime.published === false ? ' · Draft' : ''}
                                            </p>
                                          </div>
                                        </div>

                                        <span
                                          className={`px-2 py-1 rounded-[6px] text-[11px] font-semibold flex items-center gap-1 shrink-0 ${
                                            isSelected
                                              ? 'bg-[#1E88FF] text-white'
                                              : 'bg-white/5 text-[#CBD5E1] border border-white/10'
                                          }`}
                                        >
                                          {isSelected ? (
                                            <>
                                              <Check className="w-3 h-3" />
                                              <span>Added</span>
                                            </>
                                          ) : (
                                            <>
                                              <Plus className="w-3 h-3" />
                                              <span>Add</span>
                                            </>
                                          )}
                                        </span>
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Save Bar */}
        {isDirty && (
          <AdminStickySaveBar
            message="Unsaved homepage layout adjustments"
            saveLabel="Save layout"
            saving={saving}
            onSave={handleSaveAll}
            onDiscard={loadData}
          />
        )}
      </div>
    </AdminLayout>
  );
};
