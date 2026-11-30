'use client';

import * as React from 'react';
import NextLink from 'next/link';

/**
 * next/link with prefetching OFF by default.
 *
 * Every portal page is dynamic and session-specific, so Next's automatic prefetch
 * would render every visible link's route on the server for every page view
 * (20+ extra requests per user). With thousands of concurrent users that is the
 * dominant load, so routes are fetched only when actually clicked.
 * Pass prefetch explicitly to opt back in for a specific link.
 */
const AppLink = React.forwardRef<HTMLAnchorElement, React.ComponentProps<typeof NextLink>>(
  function AppLink({ prefetch = false, ...props }, ref) {
    return <NextLink ref={ref} prefetch={prefetch} {...props} />;
  },
);

export default AppLink;
