import { bunRuntime } from './consumer.ts';
import { cssLoadingTests } from './cssPackageSuite.ts';
import { importsLoadingTests } from './imports/packageSuite.ts';
import { describePackage } from './packageHarness.ts';
import { loadingTests } from './packageSuite.ts';

// Bun runs only the tests that load the package; lint and fix results match Node's.
describePackage(bunRuntime, [loadingTests, importsLoadingTests, cssLoadingTests]);
