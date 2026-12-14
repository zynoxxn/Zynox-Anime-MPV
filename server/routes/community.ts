import { Router } from 'express';
import { getAdminDb, optionalAuthenticateUser, type AuthenticatedRequest } from '../firebaseAdmin';
import { FieldValue } from 'firebase-admin/firestore';
import { createRateLimiter, sanitizeString, sanitizeSafeHttpUrl } from '../security';

const router = Router();

// Strict rate limiter for community submissions: 15 submissions per 15 minutes per IP
const communitySubmissionLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  message: 'Too many submissions. Please wait 15 minutes before submitting another request.',
});

/**
 * POST /api/requests
 * Submits an anime request with server-side validation, URL safety checks,
 * and token-verified user identity (never trusting client-supplied userId/email).
 */
router.post('/requests', communitySubmissionLimiter, optionalAuthenticateUser, async (req: AuthenticatedRequest, res) => {
  const { title, animeUrl, preferredLanguage, notes } = req.body || {};

  if (!title || typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'Anime title is required.' });
  }

  const cleanTitle = sanitizeString(title, 200);
  if (cleanTitle.length < 2) {
    return res.status(400).json({ error: 'Title is too short.' });
  }

  // Derive user identity strictly from verified Firebase Auth token
  // Never store private email addresses on publicly readable animeRequests documents
  const verifiedUid = req.user?.uid || null;
  const verifiedDisplayName = req.user?.name
    ? sanitizeString(req.user.name, 100)
    : req.user
      ? 'Member'
      : 'Guest';

  try {
    const db = getAdminDb();
    const docRef = await db.collection('animeRequests').add({
      title: cleanTitle,
      animeUrl: sanitizeSafeHttpUrl(animeUrl, 500),
      preferredLanguage: sanitizeString(preferredLanguage || 'HINDI_DUB', 50),
      notes: notes ? sanitizeString(notes, 1000) : '',
      userName: verifiedDisplayName,
      userId: verifiedUid,
      status: 'pending', // Enforce pending status
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    res.json({ success: true, id: docRef.id });
  } catch (err) {
    console.error('[SECURITY] Failed to save anime request:', err);
    res.status(500).json({ error: 'Failed to submit anime request.' });
  }
});

/**
 * POST /api/reports
 * Submits an episode playback report with validation, rate limiting, and token-verified identity.
 */
router.post('/reports', communitySubmissionLimiter, optionalAuthenticateUser, async (req: AuthenticatedRequest, res) => {
  const { animeId, episodeId, animeTitle, episodeNumber, issueType, details } = req.body || {};

  if (!issueType || typeof issueType !== 'string') {
    return res.status(400).json({ error: 'Issue type is required.' });
  }

  const verifiedUid = req.user?.uid || null;
  const verifiedEmail = req.user?.email ? sanitizeString(req.user.email, 200) : 'Guest';

  try {
    const db = getAdminDb();
    const docRef = await db.collection('episodeReports').add({
      animeId: animeId ? sanitizeString(animeId, 128) : '',
      episodeId: episodeId ? sanitizeString(episodeId, 128) : '',
      animeTitle: animeTitle ? sanitizeString(animeTitle, 300) : '',
      episodeNumber: Math.max(0, Math.min(10000, Number(episodeNumber) || 1)),
      issueType: sanitizeString(issueType, 100),
      details: details ? sanitizeString(details, 1000) : '',
      userEmail: verifiedEmail,
      userId: verifiedUid,
      status: 'open', // Enforce open status
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    res.json({ success: true, id: docRef.id });
  } catch (err) {
    console.error('[SECURITY] Failed to save episode report:', err);
    res.status(500).json({ error: 'Failed to submit problem report.' });
  }
});

export default router;
