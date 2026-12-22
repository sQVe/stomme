import { nodeRuntime } from './consumer.ts';
import { cssLoadingTests } from './cssPackageSuite.ts';
import { importsBehaviorTests, importsLoadingTests } from './imports/packageSuite.ts';
import { describePackage } from './packageHarness.ts';
import { behaviorTests, loadingTests } from './packageSuite.ts';

describePackage(nodeRuntime, [
  loadingTests,
  importsLoadingTests,
  cssLoadingTests,
  behaviorTests,
  importsBehaviorTests,
]);
