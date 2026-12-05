// A project path is written with `/` and is relative to the project root.

export const hasParentPart = (path: string): boolean => path.split('/').includes('..');

// One spelling for one location: no empty parts and no `.` parts. The project root reads as ''.
export const normalizePath = (path: string): string =>
  path
    .split('/')
    .filter((part) => part !== '' && part !== '.')
    .join('/');

export const isInsideFolder = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(`${folder}/`);
