import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'redis') {
      throw new Error('Redis is unavailable');
    }

    return nextResolve(specifier, context);
  },
});
