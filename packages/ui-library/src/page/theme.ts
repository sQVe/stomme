import { button, make } from './elements.ts';

const themes = ['System', 'Light', 'Dark'] as const;

type Theme = (typeof themes)[number];

const key = 'stomme-ui-library-theme';

/** What each rule asked about the system, before a theme replaced it. */
const asked = new Map<CSSMediaRule, string>();

const nestedIn = (owner: CSSStyleSheet | CSSRule): readonly CSSRule[] => {
  try {
    return 'cssRules' in owner && owner.cssRules instanceof CSSRuleList ? [...owner.cssRules] : [];
  } catch {
    // The browser hides the rules of a sheet from another site.
    return [];
  }
};

const themeRules = (rules: readonly CSSRule[]): readonly CSSMediaRule[] =>
  rules.flatMap((rule) =>
    rule instanceof CSSMediaRule && rule.conditionText.includes('prefers-color-scheme')
      ? [rule]
      : themeRules(nestedIn(rule)),
  );

const allThemeRules = () =>
  [...document.styleSheets].flatMap((sheet) => themeRules(nestedIn(sheet)));

const pickedTheme = (): Theme =>
  themes.find((theme) => theme === sessionStorage.getItem(key)) ?? 'System';

/** Whether the styles of the project draw a dark theme too. */
export const hasDarkTheme = (): boolean => {
  const { colorScheme } = getComputedStyle(document.documentElement);
  const isBoth = colorScheme.includes('light') && colorScheme.includes('dark');

  return isBoth || asked.size > 0 || allThemeRules().length > 0;
};

const schemeQuestion = /\(\s*prefers-color-scheme\s*:\s*(?<scheme>\w+)\s*\)/gu;

/** Keeps the other conditions, such as the width of the window. */
const answerFor = (question: string, theme: Theme) =>
  theme === 'System'
    ? question
    : question.replaceAll(schemeQuestion, (_, scheme: string) =>
        scheme === theme.toLowerCase() ? '(min-width: 0px)' : '(max-width: 0px)',
      );

/** The styles follow the system, so another theme changes what their question about it means. */
export const applyTheme = (): void => {
  const theme = pickedTheme();

  for (const rule of allThemeRules()) {
    asked.set(rule, rule.media.mediaText);
  }

  for (const [rule, question] of asked) {
    rule.media.mediaText = answerFor(question, theme);
  }

  document.documentElement.style.colorScheme = theme === 'System' ? '' : theme.toLowerCase();
};

/** Buttons that change the theme and leave every example as it is. */
export const themeButtons = (changed: () => void): HTMLElement => {
  const group = make('div', 'library-choices');

  const showPicked = () => {
    for (const one of group.children) {
      one.setAttribute('aria-pressed', String(one.textContent === pickedTheme()));
    }
  };

  const buttons = themes.map((theme) =>
    button('library-theme', theme, () => {
      sessionStorage.setItem(key, theme);
      applyTheme();
      showPicked();
      changed();
    }),
  );

  group.append(...buttons);

  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Theme');
  showPicked();

  return group;
};
