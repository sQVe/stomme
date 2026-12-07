import { nodeRuntime } from './consumer.ts';
import { importsBehaviorTests, importsLoadingTests } from './imports/packageSuite.ts';
import { behaviorTests, describePackage, loadingTests } from './packageSuite.ts';

describePackage(nodeRuntime, [
  loadingTests,
  importsLoadingTests,
  behaviorTests,
  importsBehaviorTests,
]);
