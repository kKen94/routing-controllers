// The types of the schema option, and the copy of the types of the Standard Schema specification.
import type {
  StandardJSONSchemaV1 as PublishedJSONSchema,
  StandardSchemaV1 as PublishedSchema,
  StandardTypedV1 as PublishedTyped,
} from '@standard-schema/spec';
import { z } from 'zod';
import { Body, HeaderParam, JsonController, ParamSchemaError, Post, QueryParams, Session } from '../../src/index.js';
import type { SchemaIssue, StandardJSONSchemaV1, StandardSchemaV1 } from '../../src/index.js';
import type { StandardTypedV1 } from '../../src/interfaces/standard-schema.type.js';

// The copy and the types of @standard-schema/spec are assignable both ways, so that a change of either shows here.
declare const copiedSchema: StandardSchemaV1<string, number>;
declare const publishedSchema: PublishedSchema<string, number>;
export const schemaToPublished: PublishedSchema<string, number> = copiedSchema;
export const schemaFromPublished: StandardSchemaV1<string, number> = publishedSchema;

declare const copiedTyped: StandardTypedV1<string, number>;
declare const publishedTyped: PublishedTyped<string, number>;
export const typedToPublished: PublishedTyped<string, number> = copiedTyped;
export const typedFromPublished: StandardTypedV1<string, number> = publishedTyped;

declare const copiedJSONSchema: StandardJSONSchemaV1<string, number>;
declare const publishedJSONSchema: PublishedJSONSchema<string, number>;
export const jsonSchemaToPublished: PublishedJSONSchema<string, number> = copiedJSONSchema;
export const jsonSchemaFromPublished: StandardJSONSchemaV1<string, number> = publishedJSONSchema;

declare const copiedIssue: StandardSchemaV1.Issue;
declare const publishedIssue: PublishedSchema.Issue;
export const issueToPublished: PublishedSchema.Issue = copiedIssue;
export const issueFromPublished: StandardSchemaV1.Issue = publishedIssue;

interface NewUser {
  email: string;
  age: number;
}

// A validator of zod is a validator of the specification, with its input and output types.
const newUser: StandardSchemaV1<unknown, NewUser> = z.object({ email: z.email(), age: z.coerce.number().int() });

// The output of a validator, which the action receives.
type NewUserOutput = StandardSchemaV1.InferOutput<typeof newUser>;
export const output: NewUserOutput = { email: 'ann@example.com', age: 21 };
// @ts-expect-error: the output of the schema has a number for age.
export const wrongOutput: NewUserOutput = { email: 'ann@example.com', age: '21' };

@JsonController('/users')
export class UserController {
  @Post('/')
  create(@Body({ schema: newUser, required: true }) user: NewUserOutput): NewUserOutput {
    return user;
  }

  @Post('/session')
  session(
    @Session({ schema: z.object({ visits: z.number() }) }) session: { visits: number },
    @HeaderParam('x-key', { schema: z.string().min(8), required: true }) key: string,
    @QueryParams({ schema: z.object({ page: z.coerce.number() }) }) query: { page: number },
  ): unknown {
    return { session, key, query };
  }

  @Post('/wrong')
  wrong(
    // @ts-expect-error: the schema option takes a Standard Schema validator.
    @Body({ schema: { parse: (value: unknown) => value } }) body: unknown,
  ): unknown {
    return body;
  }
}

// The error gives the issues of the validator, and those of the responses.
declare const error: ParamSchemaError;
export const issues: readonly StandardSchemaV1.Issue[] = error.issues;
export const errors: SchemaIssue[] = error.errors;
export const paramName: string | undefined = error.paramName;
export const detailsErrors: SchemaIssue[] = error.toProblemDetails().errors;
