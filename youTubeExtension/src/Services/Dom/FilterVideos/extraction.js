function cleanYouTubeText(value) {
  return (value ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function asYouTubeElement(value) {
  if (typeof value !== 'string') return value;

  const template = document.createElement('template');
  template.innerHTML = value;
  return template.content.firstElementChild;
}

function normalizeDuration(text) {
    const parts = text.trim().split(':');
    let hours, minutes, seconds;
    if (parts.length === 2) {
        hours = '';
        minutes = parts[0];
        seconds = parts[1];
    } else if (parts.length === 3) {
        hours = parts[0];
        minutes = parts[1];
        seconds = parts[2];
    } else {
        return '';
    }

    return `${hours.padStart(5, '0')}:${minutes.padStart(2, '0')}:${seconds.padStart(2, '0')}`;
}

function getYouTubeMetadataRows(element) {
  const metadata = element?.querySelector('yt-content-metadata-view-model');
  if (!metadata) return [];

  return Array.from(metadata.children).filter((child) =>
    child.classList.contains('ytContentMetadataViewModelMetadataRow')
  );
}

function getYouTubeMetadataItems(row) {
  return Array.from(row?.children ?? [])
    .filter((child) =>
      child.classList.contains('ytContentMetadataViewModelMetadataText')
    )
    .map((child) => ({
      text: cleanYouTubeText(child.textContent),
      label: cleanYouTubeText(child.getAttribute('aria-label')),
    }));
}

function isYouTubeCollection(element) {
  return Boolean(
    element?.querySelector('.ytLockupViewModelCollectionStack2')
  );
}

function isYouTubeCollectionLabel(text) {
  return /^(?:kurs|playlist|podcast aufrufen|vollständigen kurs ansehen|komplette playlist ansehen)$/i
    .test(text);
}

function isYouTubeViewOrDate(item) {
  return /aufrufe/i.test(item.label) ||
    /^(?:vor\s|heute aktualisiert\b)/i.test(item.text) ||
    /^(?:vor\s|heute aktualisiert\b)/i.test(item.label);
}

function getYouTubeAdChannelNames(element) {
  const line = element?.querySelector(
    '[class*="ytwFeedAdMetadataViewModelHostMetadataAdBadgeDetailsLineContainerStyleStandard"]'
  );

  if (!line) return [];

  const text = cleanYouTubeText(line.textContent)
    .replace(/^gesponsert\s+/i, '');

  return text ? [text] : [];
}

export function getChannelNames(input) {
  const element = asYouTubeElement(input);
  if (!element) return [];

  const row = getYouTubeMetadataRows(element).find((candidate) => {
    return getYouTubeMetadataItems(candidate).length > 0 &&
      !candidate.querySelector('.ytContentMetadataViewModelLeadingIcon');
  });

  if (!row) return getYouTubeAdChannelNames(element);

  const collection = isYouTubeCollection(element);
  const collab = Boolean(
    element.querySelector('yt-avatar-stack-view-model')
  );
  const names = [];

  for (const item of getYouTubeMetadataItems(row)) {
    if (!item.text || isYouTubeViewOrDate(item)) continue;

    const parts = collab
      ? item.text.split(/\s+und\s+/iu)
      : [item.text];

    for (let part of parts) {
      part = cleanYouTubeText(part);

      if (collab) {
        part = part.replace(/^und\s+/iu, '');
      }

      if (!part || /^\d+\s+weitere$/iu.test(part)) continue;
      if (collection && isYouTubeCollectionLabel(part)) continue;
      if (!names.includes(part)) names.push(part);
    }
  }

  return names.length
    ? names
    : getYouTubeAdChannelNames(element);
}

export function getVideoTitle(input) {
  const element = asYouTubeElement(input);
  if (!element) return '';

  const heading = element.querySelector(
    'h3.ytLockupMetadataViewModelHeadingReset[title]'
  );
  const link = element.querySelector(
    'a.ytLockupMetadataViewModelTitle'
  );
  const adTitle = element.querySelector(
    '[class*="ytwFeedAdMetadataViewModelHostTextsStyleStandardHeadline"]'
  );

  return cleanYouTubeText(
    heading?.getAttribute('title') ||
    link?.textContent ||
    adTitle?.textContent
  );
}

export function getVideoDuration(input) {
  const element = asYouTubeElement(input);
  if (!element) return '';

  const badges = element.querySelectorAll(
    'badge-shape.ytBadgeShapeThumbnailDefault .ytBadgeShapeText'
  );

  for (const badge of badges) {
    const text = cleanYouTubeText(badge.textContent);

    if (/^(?:\d+:)?\d{1,3}:[0-5]\d$/.test(text)) {
      return normalizeDuration(text);
    }
  }

  return '';
}

export function getIsMusicChannel(
  input,
  musicPattern = /\b(?:music|musik|musical|vevo|radio|audio|artist|band|song|drum)/iu
) {
  return getChannelNames(input).some((name) => {
    musicPattern.lastIndex = 0;
    return musicPattern.test(name);
  });
}