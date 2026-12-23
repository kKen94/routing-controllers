// The TypeScript examples of README.md, as check-readme.mjs type-checks them against the build in dist/, and as
// create-consumer.mjs writes them into a project that installs the packed package, for CI to type-check them with
// each supported version of TypeScript.
import { readFileSync } from 'node:fs';

/**
 * The names the examples use without declaring them: the controllers, the classes and the services of the application
 * that the text around an example describes. Each example is a module of its own, in which what it declares hides
 * these.
 */
export const PRELUDE = `declare class UserController {}
declare class PostController {}
declare class ProfileController {}
declare class CartController {}
declare class CustomerController {}
declare class AuditMiddleware {}
declare class FlushInterceptor {}
declare class NewCustomer {
  name: string;
  email: string;
  address: { street: string; city: string };
}
declare class NewPost {
  title: string;
  body: string;
}
declare class PostChanges {
  title?: string;
  body?: string;
}
declare class PostRecord {
  id: number;
  title: string;
  body: string;
}
declare class User {
  id: number;
  email: string;
  roles: string[];
}
declare class Tag {
  id: number;
  name: string;
}
declare class ProductDto {
  id: number;
  name: string;
}
declare class ErrorDto {
  message: string;
}
interface Repository<T> {
  list(): Promise<T[]>;
  find(id: number): Promise<T | undefined>;
}
declare const posts: {
  list(page: number): Promise<PostRecord[]>;
  find(id: number): Promise<PostRecord | undefined>;
  search(text: string | undefined, limit: number): Promise<PostRecord[]>;
  create(post: NewPost): Promise<PostRecord>;
  update(id: number, changes: PostChanges): Promise<PostRecord>;
  remove(id: number): Promise<void>;
};
declare const users: Repository<User>;
declare const accounts: Repository<object>;
declare const reports: Repository<object>;
declare const audits: Repository<object>;
declare const tagRepository: Repository<Tag>;
declare const invoices: { list(tenantId: string): Promise<object[]> };
declare const catalog: { find(id: number): ProductDto };
declare const prices: import('node:events').EventEmitter;
declare const webhookSecret: string;
declare const requestScoped: ReadonlySet<unknown>;
declare const unitOfWork: { flush(): Promise<void> };
declare const logger: {
  info(message: string, ...details: unknown[]): void;
  error(message: string, ...details: unknown[]): void;
};
declare function buildReport(query: unknown): string;
declare function userFromToken(authorization: string | undefined): Promise<User | undefined>;
`;

/**
 * The modules of the application that the examples import by a relative path, such as `./user-controller.js`, by the
 * name of their file next to the examples.
 */
export const MODULES = {
  'user-controller.ts': 'export declare class UserController {}\n',
  'member-controller.ts': 'export declare class MemberController {}\n',
  'server-options.ts':
    "import type { RoutingControllersOptions } from '@kken94/routing-controllers';\n\n" +
    'export declare const serverOptions: RoutingControllersOptions;\n',
};

/** The settings of the compilation, as in a tsconfig.json: experimentalDecorators, which the library needs. */
export const COMPILER_OPTIONS = {
  experimental: {
    target: 'es2022',
    lib: ['es2022'],
    module: 'nodenext',
    moduleResolution: 'nodenext',
    // A server application: the examples use the globals of Node.js, such as process and console.
    types: ['node'],
    strict: true,
    // The examples declare their fields without initializers, as most applications do: the transformations set them.
    strictPropertyInitialization: false,
    skipLibCheck: false,
    noEmit: true,
    experimentalDecorators: true,
    emitDecoratorMetadata: true,
  },
};

const OPENING_FENCE = /^( *)(`{3,}|~{3,})\s*(\S*)/;
const SKIPPED = /^<!-- not compiled: .+ -->$/;

/**
 * Reads the examples of a Markdown file: its code blocks fenced as `typescript` or `ts`, but the ones that follow a
 * line `<!-- not compiled: <reason> -->`.
 *
 * @param {string} path - The Markdown file.
 * @returns {{ line: number; code: string }[]} Each example with the line of the file where its code starts.
 */
export function readExamples(path) {
  const lines = readFileSync(path, 'utf8').split('\n');
  /** @type {{ line: number; code: string }[]} */
  const examples = [];
  for (let index = 0; index < lines.length; index++) {
    const opening = OPENING_FENCE.exec(lines[index] ?? '');
    if (!opening) continue;
    const [, indent = '', fence = '', language] = opening;
    // The block ends at a line of the same fence character, at least as long as the opening fence.
    const closing = lines.findIndex((line, after) => {
      const trimmed = line.trim();
      return after > index && trimmed.length >= fence.length && [...trimmed].every(char => char === fence[0]);
    });
    const end = closing === -1 ? lines.length : closing;
    // Prettier puts a blank line between the comment and the block.
    const previous = lines.slice(0, index).findLast(line => line.trim() !== '') ?? '';
    if ((language === 'typescript' || language === 'ts') && !SKIPPED.test(previous.trim())) {
      const code = lines.slice(index + 1, end).map(line => line.slice(indent.length));
      examples.push({ line: index + 2, code: code.join('\n') });
    }
    index = end;
  }
  return examples;
}
