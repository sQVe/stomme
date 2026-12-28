import { Layer, ManagedRuntime } from 'effect';
import type { Plugin } from 'vite-plus';

import type { Entry } from './entry.ts';
import { listExamples } from './links.ts';
import { entriesModule, globsOf, packageName, pageHtml, pageModule } from './modules.ts';
import type { UiLibraryOptions } from './modules.ts';

export type { UiLibraryOptions } from './modules.ts';

export const pluginName = 'stomme-ui-library';
export const libraryPath = 'ui-library/';

const entriesId = `${packageName}/entries`;
const pageId = 'virtual:stomme-ui-library/page';
const movedTemporarily = 302;

/** `entriesOf` made the list, in the module that this plugin wrote. */
const isEntries = (value: unknown): value is readonly Entry[] => Array.isArray(value);

/** Serves the library at `/ui-library/` on the development server. A build never holds it. */
export const uiLibrary = (options: UiLibraryOptions): Plugin<{ options: UiLibraryOptions }> => {
  let root = '';

  return {
    name: pluginName,
    apply: 'serve',
    enforce: 'pre',
    api: { options },
    config: ({ optimizeDeps }) => {
      // Vite looks for packages in every HTML file until someone names the files. It must also look in
      // the examples: a package that it finds late reloads the page in the middle of a check.
      const usual = optimizeDeps?.entries === undefined ? ['**/*.html'] : [];
      const setup = options.setup === undefined ? [] : [options.setup];
      const examples = globsOf(options).map((glob) => glob.slice(1));

      return {
        optimizeDeps: {
          entries: [...usual, ...examples, ...setup],
          include: [packageName, `${packageName}/page`],
        },
      };
    },
    configResolved: (config) => {
      ({ root } = config);
    },
    resolveId: (id) => (id === entriesId || id === pageId ? `\0${id}` : undefined),
    load: (id) => {
      if (id === `\0${entriesId}`) {
        return entriesModule(options);
      }

      return id === `\0${pageId}` ? pageModule(options, root) : undefined;
    },
    configureServer: (server) => {
      const runtime = ManagedRuntime.make(Layer.empty);

      server.httpServer?.once('close', () => {
        runtime.dispose().catch(() => undefined);
      });

      const address = `${server.config.base}${libraryPath}`;

      server.middlewares.use((request, response, next) => {
        const { url = '' } = request;
        const [path = '', query] = url.split('?', 2);
        const search = query === undefined ? '' : `?${query}`;

        if (`${path}/` === address) {
          response.writeHead(movedTemporarily, { Location: `${address}${search}` }).end();

          return;
        }

        const send = (type: string, text: string) => {
          response.setHeader('Content-Type', type);
          response.setHeader('Cache-Control', 'no-cache');
          response.end(text);
        };

        const sendPage = async () => {
          // Vite adds its base to the address.
          const html = pageHtml(options, `/@id/${pageId}`);

          send('text/html', await server.transformIndexHtml(url, html));
        };

        const sendList = async () => {
          const { entries } = await server.ssrLoadModule(entriesId);

          if (!isEntries(entries)) {
            throw new TypeError(`${entriesId} has no list of examples.`);
          }

          const list = await runtime.runPromise(
            listExamples(entries, options.marks ?? [], address),
          );

          send('application/json', JSON.stringify(list, null, 2));
        };

        if (path === address) {
          sendPage().catch(next);
        } else if (path === `${address}list.json`) {
          sendList().catch(next);
        } else {
          next();
        }
      });
    },
  };
};
