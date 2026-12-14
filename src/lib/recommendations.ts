import type { Anime } from '../types/anime';
import type {
  WatchProgress,
  WatchHistoryItem,
  WatchlistItem,
  FavoriteItem,
} from '../types/library';
import {
  applyLatestSeasonPoster,
  cleanAnimeTitle,
  isAnimeDeleted,
  isHentaiAnime,
} from './firestore/anime';

export interface UserTasteSignals {
  continueWatching?: WatchProgress[];
  history?: WatchHistoryItem[];
  watchlist?: WatchlistItem[];
  favorites?: FavoriteItem[];
}

export interface PersonalizedRecommendationResult {
  items: Anime[];
  reasonLabel: string;
}

const normalizeKey = (val?: string): string => (val || '').trim().toLowerCase();

/**
 * Computes real personalized anime recommendations from the user's actual watch progress,
 * watch history, favorites, and watchlist. Works seamlessly for both signed-in users
 * (Firestore) and guests (localStorage).
 */
export function getPersonalizedRecommendations(
  catalog: Anime[],
  signals: UserTasteSignals,
  limit = 14
): PersonalizedRecommendationResult {
  const continueWatching = signals.continueWatching || [];
  const history = signals.history || [];
  const watchlist = signals.watchlist || [];
  const favorites = signals.favorites || [];

  const totalSignals =
    continueWatching.length + history.length + watchlist.length + favorites.length;
  if (!catalog.length || totalSignals === 0) {
    return { items: [], reasonLabel: '' };
  }

  // Build quick lookup map from catalog by id and slug
  const catalogByKey = new Map<string, Anime>();
  for (const anime of catalog) {
    if (!anime) continue;
    if (anime.id) catalogByKey.set(normalizeKey(anime.id), anime);
    if (anime.slug) catalogByKey.set(normalizeKey(anime.slug), anime);
  }

  const seenUserKeys = new Set<string>();
  const genreWeights = new Map<string, number>();
  const genreDisplayNames = new Map<string, string>();
  const studioWeights = new Map<string, number>();
  let anchorTitle = '';
  let userEngagedAdult = false;

  const addSeed = (
    animeId?: string,
    animeSlug?: string,
    fallbackTitle?: string,
    fallbackGenres?: string[],
    weight = 1
  ) => {
    const idKey = normalizeKey(animeId);
    const slugKey = normalizeKey(animeSlug);
    if (idKey) seenUserKeys.add(idKey);
    if (slugKey) seenUserKeys.add(slugKey);

    const matched =
      (idKey && catalogByKey.get(idKey)) || (slugKey && catalogByKey.get(slugKey)) || null;

    if (matched) {
      if (matched.id) seenUserKeys.add(normalizeKey(matched.id));
      if (matched.slug) seenUserKeys.add(normalizeKey(matched.slug));
      if (isHentaiAnime(matched)) {
        userEngagedAdult = true;
      } else if (!anchorTitle) {
        anchorTitle = cleanAnimeTitle(matched.title);
      }

      const studio = normalizeKey(matched.studio);
      if (studio) {
        studioWeights.set(studio, (studioWeights.get(studio) || 0) + weight);
      }
    } else if (!anchorTitle && fallbackTitle) {
      anchorTitle = cleanAnimeTitle(fallbackTitle);
    }

    const rawGenres = matched?.genres?.length ? matched.genres : fallbackGenres || [];
    for (const g of rawGenres) {
      const clean = (g || '').trim();
      const key = clean.toLowerCase();
      if (!key || key === 'anime') continue;
      if (key === 'hentai') {
        userEngagedAdult = true;
        continue;
      }
      genreWeights.set(key, (genreWeights.get(key) || 0) + weight);
      if (!genreDisplayNames.has(key)) genreDisplayNames.set(key, clean);
    }
  };

  // Prioritize strongest positive taste signals first
  favorites.slice(0, 15).forEach((f) => {
    addSeed(f.animeId, f.animeSlug, f.animeTitle, f.genres, 3.6);
  });

  continueWatching.slice(0, 10).forEach((p, idx) => {
    const recencyBoost = Math.max(1.8, 3.0 - idx * 0.2);
    addSeed(p.animeId, p.animeSlug, p.animeTitle, undefined, recencyBoost);
  });

  watchlist.slice(0, 20).forEach((w) => {
    const statusBoost = w.status === 'watching' || w.status === 'completed' ? 2.4 : 1.7;
    addSeed(w.animeId, w.animeSlug, w.animeTitle, w.genres, statusBoost);
  });

  history.slice(0, 25).forEach((h, idx) => {
    const decay = Math.max(0.7, 1.5 - idx * 0.04);
    addSeed(h.animeId, h.animeSlug, h.animeTitle, undefined, decay);
  });

  if (genreWeights.size === 0 && studioWeights.size === 0) {
    return { items: [], reasonLabel: '' };
  }

  // Deduplicate candidates and score unwatched catalog titles
  const candidateSeen = new Set<string>();
  const scored: { anime: Anime; score: number; matchedGenreCount: number }[] = [];

  for (const rawAnime of catalog) {
    if (!rawAnime) continue;
    const idKey = normalizeKey(rawAnime.id);
    const slugKey = normalizeKey(rawAnime.slug);
    const canonical = idKey || slugKey;
    if (!canonical || candidateSeen.has(canonical)) continue;
    candidateSeen.add(canonical);

    if (isAnimeDeleted(rawAnime.id) || (rawAnime.slug && isAnimeDeleted(rawAnime.slug))) {
      continue;
    }
    // Keep homepage recommendations safe unless strictly non-hentai
    if (isHentaiAnime(rawAnime) && !userEngagedAdult) {
      continue;
    }
    if (isHentaiAnime(rawAnime)) {
      continue;
    }

    // Exclude titles the user already watched or saved
    if ((idKey && seenUserKeys.has(idKey)) || (slugKey && seenUserKeys.has(slugKey))) {
      continue;
    }

    let score = 0;
    let matchedGenreCount = 0;
    const genres = rawAnime.genres || [];
    for (const g of genres) {
      const w = genreWeights.get(normalizeKey(g));
      if (w) {
        score += w;
        matchedGenreCount += 1;
      }
    }

    const studio = normalizeKey(rawAnime.studio);
    if (studio && studioWeights.has(studio)) {
      score += (studioWeights.get(studio) || 0) * 0.85;
    }

    if (score <= 0) continue;

    // Gentle quality & popularity tie-breaker so top recommendations feel curated
    const rating = Number(rawAnime.rating) || 0;
    const views = Number(rawAnime.viewsCount) || 0;
    score += rating * 0.35 + Math.log10(Math.max(10, views)) * 0.45;
    if (matchedGenreCount >= 2) {
      score += 1.4;
    }

    scored.push({
      anime: applyLatestSeasonPoster(rawAnime),
      score,
      matchedGenreCount,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const items = scored.slice(0, limit).map((entry) => entry.anime);

  if (items.length === 0) {
    return { items: [], reasonLabel: '' };
  }

  // Build concise, natural plain-text reason label
  const topGenres = Array.from(genreWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([key]) => genreDisplayNames.get(key) || key);

  let reasonLabel = 'Based on your taste';
  if (anchorTitle && anchorTitle.length <= 28) {
    reasonLabel = `Because you watched ${anchorTitle}`;
  } else if (topGenres.length >= 2) {
    reasonLabel = `${topGenres[0]} & ${topGenres[1]} picks`;
  } else if (topGenres.length === 1) {
    reasonLabel = `More ${topGenres[0]} for you`;
  }

  return { items, reasonLabel };
}
