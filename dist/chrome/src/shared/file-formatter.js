import { DIFFICULTIES, LANGUAGES } from './constants.js';
import { normalizeLanguageKey } from './duplicate-detector.js';

export function padProblemNumber(num) {
  const parsed = Number.parseInt(String(num || '').replace(/\D+/g, ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return '0000';
  return String(parsed).padStart(4, '0');
}

export function sanitizeSlug(input) {
  return String(input || 'problem')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'problem';
}

export function normalizeDifficulty(difficulty) {
  const normalized = String(difficulty || '').trim().toLowerCase();
  const found = DIFFICULTIES.find((d) => d.toLowerCase() === normalized);
  return found || 'Medium';
}

export function getLanguageMeta(language) {
  const key = normalizeLanguageKey(language);
  return LANGUAGES[key] || { label: language || 'Text', ext: 'txt', comment: '//' };
}

export function getTopicFolderName(topic, folderStyle = 'title') {
  if (!topic) return folderStyle === 'kebab' ? 'arrays' : 'Arrays';
  return folderStyle === 'kebab' ? topic.slug : topic.folderName;
}

export function getDifficultyFolderName(difficulty, folderStyle = 'title') {
  const clean = normalizeDifficulty(difficulty);
  return folderStyle === 'kebab' ? clean.toLowerCase() : clean;
}

/**
 * Builds the canonical repository file path:
 * <TopicFolder>/<DifficultyFolder>/<0001-problem-slug>/<0001-problem-slug>[.v2].<ext>
 */
export function buildSolutionPath({
  number,
  slug,
  title,
  difficulty,
  primaryTopic,
  language,
  versionNumber = 1,
  useVersionSuffix = false,
  folderStyle = 'title',
}) {
  const topicFolder = getTopicFolderName(primaryTopic, folderStyle);
  const difficultyFolder = getDifficultyFolderName(difficulty, folderStyle);
  const padded = padProblemNumber(number);
  const cleanSlug = sanitizeSlug(slug || title);
  const langMeta = getLanguageMeta(language);
  const versionSuffix = useVersionSuffix && versionNumber > 1 ? `.v${versionNumber}` : '';
  const problemFolderName = `${padded}-${cleanSlug}`;
  const problemDir = `${topicFolder}/${difficultyFolder}/${problemFolderName}`;
  const fileName = `${padded}-${cleanSlug}${versionSuffix}.${langMeta.ext}`;
  return {
    directory: problemDir,
    problemFolderName,
    readmePath: `${problemDir}/README.md`,
    fileName,
    filePath: `${problemDir}/${fileName}`,
    ext: langMeta.ext,
    languageLabel: langMeta.label,
  };
}

/**
 * Formats the solution source file with an optional structured metadata header comment,
 * preserving the exact submitted code body and indentation.
 */
export function formatSolutionContent(problem, classification, settings = {}) {
  const code = String(problem.code || '').replace(/\r\n/g, '\n');
  if (!settings.includeHeaderComment) {
    return code.endsWith('\n') ? code : `${code}\n`;
  }

  const langMeta = getLanguageMeta(problem.language);
  const c = langMeta.comment;
  const secondary = (classification.secondaryTopics || []).map((t) => t.label).join(', ') || 'None';
  const tags = (classification.rawTags || []).join(', ') || 'None';
  const url = problem.url || `https://leetcode.com/problems/${problem.slug}/`;
  const perfParts = [];
  if (problem.runtime) perfParts.push(`Runtime: ${problem.runtime}`);
  if (problem.runtimePercentile != null) perfParts.push(`(${Number(problem.runtimePercentile).toFixed(1)}%)`);
  if (problem.memory) perfParts.push(`Memory: ${problem.memory}`);
  if (problem.memoryPercentile != null) perfParts.push(`(${Number(problem.memoryPercentile).toFixed(1)}%)`);

  const lines = [
    `${c} Problem: ${problem.number ? `${problem.number}. ` : ''}${problem.title || problem.slug}`,
    `${c} URL: ${url}`,
    `${c} Difficulty: ${normalizeDifficulty(problem.difficulty)}`,
    `${c} Primary Topic: ${classification.primaryTopic?.label || 'Arrays'}`,
    `${c} Secondary Topics: ${secondary}`,
    `${c} LeetCode Tags: ${tags}`,
    `${c} Language: ${langMeta.label}`,
  ];

  if (perfParts.length > 0) {
    lines.push(`${c} Performance: ${perfParts.join(' ')}`);
  }
  lines.push(`${c} Synced At: ${problem.submittedAt || new Date().toISOString()}`);
  lines.push('');

  const body = code.endsWith('\n') ? code : `${code}\n`;
  return `${lines.join('\n')}\n${body}`;
}

/**
 * Generates a meaningful Git commit message from the configured template.
 */
export function buildCommitMessage(problem, classification, settings = {}) {
  const template =
    settings.commitMessageTemplate || '[{difficulty}] {number}. {title} ({topic}) - {language}';
  const langMeta = getLanguageMeta(problem.language);
  const number = problem.number ? String(problem.number) : '0';
  const replacements = {
    difficulty: normalizeDifficulty(problem.difficulty),
    number,
    paddedNumber: padProblemNumber(number),
    title: problem.title || problem.slug || 'Solution',
    slug: problem.slug || 'solution',
    topic: classification.primaryTopic?.label || 'Arrays',
    language: langMeta.label,
    runtime: problem.runtime || 'N/A',
    memory: problem.memory || 'N/A',
  };

  let msg = template;
  for (const [key, val] of Object.entries(replacements)) {
    msg = msg.replaceAll(`{${key}}`, val);
  }
  return msg.trim();
}

/**
 * Builds a direct GitHub blob URL for a synced file path when repo metadata is configured.
 */
export function buildGitHubFileUrl(auth, filePath) {
  if (!auth?.repoOwner || !auth?.repoName || !filePath) return null;
  const branch = auth.branch || 'main';
  const encodedBranch = encodeURIComponent(branch);
  const encodedPath = String(filePath)
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  if (!encodedPath) return null;
  return `https://github.com/${encodeURIComponent(auth.repoOwner)}/${encodeURIComponent(
    auth.repoName
  )}/blob/${encodedBranch}/${encodedPath}`;
}
