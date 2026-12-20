import LibraryWorkspace from '~/components/Library';

/**
 * Route shell for the unified Library. The route must live inside Root so
 * `PromptGroupsProvider` and the authenticated shell are available.
 */
export default function LibraryRoute() {
  return <LibraryWorkspace />;
}
