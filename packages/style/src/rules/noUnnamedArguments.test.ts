import { ruleTester } from '../../tests/ruleTester.ts';
import { noUnnamedArgumentsRule } from './noUnnamedArguments.ts';

ruleTester.run('no-unnamed-arguments', noUnnamedArgumentsRule, {
  valid: [
    `const status = isOpen ? 'open' : 'closed';

    send(status);`,
    `const names = items.filter(isOpen).map(toName);

    send(names);`,
    'send({ ...(model === undefined ? {} : { model }) });',
    'send({ ...(model === undefined ? { model } : {}) });',
    'send(getUser());',
    'send(user.name());',
    'send(user.profile.name());',
    'send(getUser().name);',
    'send(record[key]);',
    'send((ok ? a : b).name);',
    'send(user.name().length);',
    'send(items.filter(isOpen).length > 0);',
    'items.filter(isOpen).map(toName);',
    'items.map((item) => (item.open ? 1 : 2));',
    'items.map((item) => item.open ? 1 : 2);',
    'send({ key: 1 });',
    `const label = ok ? a : b; send(\`\${label}\`);`,
  ],
  invalid: [
    {
      code: "send(isOpen ? 'open' : 'closed');",
      errors: [
        {
          message: 'Assign this ternary to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send(items.filter(isOpen).map(toName));',
      errors: [
        {
          message: 'Assign this call chain to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'new Report(a.b().c());',
      errors: [
        {
          message: 'Assign this call chain to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send((flag ? a : b) as string);',
      errors: [
        {
          message: 'Assign this ternary to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send(a?.b()?.c());',
      errors: [
        {
          message: 'Assign this call chain to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send({ status: flag ? a : b });',
      errors: [
        {
          message: 'Assign this ternary to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send([flag ? a : b]);',
      errors: [
        {
          message: 'Assign this ternary to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send(...(flag ? a : b));',
      errors: [
        {
          message: 'Assign this ternary to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send((a?.b()).c());',
      errors: [
        {
          message: 'Assign this call chain to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send({ ...make().value() });',
      errors: [
        {
          message: 'Assign this call chain to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send({ ...(flag ? { left } : { right }) });',
      errors: [
        {
          message: 'Assign this ternary to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send(make().value.method());',
      errors: [
        {
          message: 'Assign this call chain to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send(flag && (ok ? a : b));',
      errors: [
        {
          message: 'Assign this ternary to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send(count + (ok ? 1 : 2));',
      errors: [
        {
          message: 'Assign this ternary to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send(!(ok ? a : b));',
      errors: [
        {
          message: 'Assign this ternary to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: `send(\`\${ok ? a : b}\`);`,
      errors: [
        {
          message: 'Assign this ternary to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send({ [ok ? a : b]: 1 });',
      errors: [
        {
          message: 'Assign this ternary to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: `send(\`\${items.filter(isOpen).map(toName)}\`);`,
      errors: [
        {
          message: 'Assign this call chain to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send(items.filter(isOpen).map(toName).length > 0);',
      errors: [
        {
          message: 'Assign this call chain to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send(a.b().c().d);',
      errors: [
        {
          message: 'Assign this call chain to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send(a.b().c().d());',
      errors: [
        {
          message: 'Assign this call chain to a named variable before passing it as an argument.',
        },
      ],
    },
    {
      code: 'send(record[ok ? a : b]);',
      errors: [
        { message: 'Assign this ternary to a named variable before passing it as an argument.' },
      ],
    },
    {
      code: 'send(record[items.filter(isOpen).map(toName)]);',
      errors: [
        {
          message: 'Assign this call chain to a named variable before passing it as an argument.',
        },
      ],
    },
  ],
});

const callChain = {
  message: 'Assign this call chain to a named variable before passing it as an argument.',
};

const viewBuilderOptions = [{ chainRoots: ['h'] }];

ruleTester.run('no-unnamed-arguments with chain roots', noUnnamedArgumentsRule, {
  valid: [
    {
      code: "view(h.main(h.h1('Bench'), h.div.class('board').onMount(measure)));",
      options: viewBuilderOptions,
    },
    {
      code: "view(h?.div.class('board').onMount(measure));",
      options: viewBuilderOptions,
    },
    {
      code: "view(h.div.class('board').onMount?.(measure));",
      options: viewBuilderOptions,
    },
    {
      code: "view(builder.div.class('board').onMount(measure));",
      options: [{ chainRoots: ['builder'] }],
    },
    {
      code: "view(h.div.children(listbox.trigger(h.button).children('Link')));",
      options: viewBuilderOptions,
    },
    {
      code: "view(h.div.children(listbox.list(h.ul.attr('aria-label', 'Notes')).children(rows)));",
      options: viewBuilderOptions,
    },
    {
      code: "view(h.div.children(toastProvider.root({ element: h.div.class('toast'), toast }).children(body)));",
      options: viewBuilderOptions,
    },
    {
      code: 'view(toastProvider.root({ element: h.div, toast } satisfies ToastOptions).children(body));',
      options: viewBuilderOptions,
    },
  ],
  invalid: [
    {
      code: "view(h.div.children(listbox.trigger(button).children('Link')));",
      options: viewBuilderOptions,
      errors: [callChain],
    },
    {
      code: 'view(h.div.children(items.map(render).concat(h.hr)));',
      options: viewBuilderOptions,
      errors: [callChain],
    },
    {
      code: 'view(h.div.children(options.merge({ element: button }).children(body)));',
      options: viewBuilderOptions,
      errors: [callChain],
    },
    {
      code: "view(h.main(h.div.class('board').onMount(measure)));",
      errors: [callChain],
    },
    {
      code: "view(h.main(items.filter(isOpen).map(toName), h.div.class('board').onMount(measure)));",
      options: viewBuilderOptions,
      errors: [callChain],
    },
    {
      code: "view(html.div.class('board').onMount(measure));",
      options: viewBuilderOptions,
      errors: [callChain],
    },
  ],
});
