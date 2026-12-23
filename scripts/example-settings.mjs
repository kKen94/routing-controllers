// What the TypeScript examples of the documents need to compile: the names that they share, and the compiler settings.
// check-examples.mjs type-checks them against the build in dist/, and create-consumer.mjs writes them into a project
// that installs the packed package, for CI to type-check them with each supported version of TypeScript.

/**
 * The names the examples use without declaring them: the controllers, the classes and the services of the application
 * that the text around an example describes. Each example is a module of its own, in which what it declares hides
 * these.
 */
export const PRELUDE = `declare class UserController {}
declare class PostController {}
declare class MemberController {}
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
declare class Credentials {
  email: string;
  password: string;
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
declare const serverOptions: import('@kken94/routing-controllers').RoutingControllersOptions;
declare const users: Repository<User>;
declare const accounts: Repository<object>;
declare const reports: Repository<object>;
declare const audits: Repository<object>;
declare const tagRepository: Repository<Tag>;
declare const invoices: { list(tenantId: string): Promise<object[]> };
declare const books: {
  findAndCount(options: { skip: number; take: number }): Promise<[{ title: string }[], number]>;
};
declare const catalog: { find(id: number): ProductDto };
declare const prices: import('node:events').EventEmitter;
declare const webhookSecret: string;
declare const requestScoped: ReadonlySet<unknown>;
declare const unitOfWork: { flush(): Promise<void> };
declare const logger: {
  info(message: string, ...details: unknown[]): void;
  error(message: string, ...details: unknown[]): void;
};
declare function sendWelcome(email: string): Promise<void>;
declare function signIn(credentials: Credentials): Promise<string>;
declare function buildReport(query: unknown): string;
declare function userFromToken(authorization: string | undefined): Promise<User | undefined>;
`;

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
