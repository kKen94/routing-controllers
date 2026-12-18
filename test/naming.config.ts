// What the conventions of routing-controllers add to the rules of naming.spec.ts, which is the same in
// class-transformer, class-validator and routing-controllers.

/** The folders whose files and folders are all named in dash-case. */
export const CHECKED_FOLDERS: readonly string[] = ['src', 'test', 'scripts'];

/**
 * The role suffixes of the files of src/, each with the folder of its role: a `body-param.decorator.ts` file sits in a
 * `decorators` folder, and every file of a `decorators` folder but index.ts is a `.decorator.ts` file. The first
 * .constant.ts file adds its role, with the constants folder, to this list.
 */
export const FOLDER_OF_ROLE: Readonly<Record<string, string>> = {
  decorator: 'decorators',
  util: 'utils',
  interface: 'interfaces',
  type: 'interfaces',
};

/** The modules that src/ never refers to, each with the reason. A module also stands for its subpaths. */
export const FORBIDDEN_MODULES: Readonly<Record<string, string>> = {
  'reflect-metadata':
    'the application loads it before its controllers; the library reads the parameter types through the Reflect API',
};

/**
 * The files a rule lets through, by the id of the rule (see naming.spec.ts) and then by path, each with its reason.
 * Keep it empty: a test fails on an entry that no longer applies.
 */
export const EXCEPTIONS: Readonly<Record<string, Readonly<Record<string, string>>>> = {};
