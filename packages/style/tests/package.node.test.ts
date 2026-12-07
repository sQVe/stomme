import { nodeRuntime } from './consumer.ts';
import { importsBehaviorTests, importsLoadingTests } from './imports/packageSuite.ts';
import { describePackage } from './packageHarness.ts';
import { behaviorTests, loadingTests } from './packageSuite.ts';

describePackage(nodeRuntime, [
  loadingTests,
  importsLoadingTests,
  behaviorTests,
  importsBehaviorTests,
]);
