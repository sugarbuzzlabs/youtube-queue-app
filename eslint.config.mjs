import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';

export default defineConfig([
  ...nextVitals,
  {
    // These existing fetch/hydration effects were allowed by the previous lint
    // preset. Keep their lifecycle unchanged during the security migration;
    // the new React performance rule still applies to all other source files.
    files: [
      'src/app/clusters/page.tsx',
      'src/app/settings/page.tsx',
      'src/components/dashboard/search-bar.tsx',
      'src/components/dashboard/watch-next.tsx',
      'src/components/theme-provider.tsx',
      'src/lib/use-delayed-flag.ts',
    ],
    rules: { 'react-hooks/set-state-in-effect': 'off' },
  },
  globalIgnores(['.next/**', 'out/**', 'build/**', 'next-env.d.ts', 'graphify-out/**']),
]);
