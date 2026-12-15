import { markdown, markdownLanguage } from '@codemirror/lang-markdown';

/**
 * Markdown with the GitHub extras (tables, task lists, strikethrough, bare web addresses). The
 * plain CommonMark base would not know them, so the editor and its tests both use this.
 */
export const markdownSupport = () => markdown({ base: markdownLanguage });
