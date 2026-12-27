/**
 * Shells below this query use the mobile drawer + bottom nav. Height is part of
 * the query so a phone in landscape (e.g. 844x390) keeps the mobile shell
 * instead of flipping to the fixed desktop sidebar.
 */
export const MOBILE_SHELL_MEDIA_QUERY = '(max-width: 768px), (max-height: 500px)';
