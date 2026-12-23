import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Converter } from '@apiture/openapi-down-convert';
import { Type } from '@kken94/class-transformer';
import {
  Allow,
  AllowIf,
  AnyOf,
  ArrayContains,
  ArrayMaxSize,
  ArrayMinSize,
  ArrayNotContains,
  ArrayNotEmpty,
  ArrayUnique,
  Contains,
  Equals,
  EqualsProperty,
  IsAbaRouting,
  IsAlpha,
  IsAlphanumeric,
  IsArray,
  IsAscii,
  IsBase32,
  IsBase58,
  IsBase64,
  IsBIC,
  IsBigInt,
  IsBoolean,
  IsBooleanString,
  IsBtcAddress,
  IsByteLength,
  IsCreditCard,
  IsCurrency,
  IsDataURI,
  IsDate,
  IsDateString,
  IsDecimal,
  IsDefined,
  IsDivisibleBy,
  IsEAN,
  IsEmail,
  IsEmpty,
  IsEnum,
  IsEthereumAddress,
  IsFirebasePushId,
  IsFQDN,
  IsFullWidth,
  IsHalfWidth,
  IsHash,
  IsHexadecimal,
  IsHexColor,
  IsHSL,
  IsIBAN,
  IsIdentityCard,
  IsIMEI,
  IsIn,
  IsInstance,
  IsInt,
  IsIP,
  IsIPRange,
  IsISBN,
  IsISIN,
  IsISO15924,
  IsISO31661Alpha2,
  IsISO31661Alpha3,
  IsISO31661Numeric,
  IsISO4217CurrencyCode,
  IsISO6391,
  IsISO8601,
  IsISRC,
  IsISSN,
  IsJSON,
  IsJWT,
  IsLatitude,
  IsLatLong,
  IsLocale,
  IsLongitude,
  IsLowercase,
  IsLuhnNumber,
  IsMACAddress,
  IsMagnetURI,
  IsMailtoURI,
  IsMilitaryTime,
  IsMimeType,
  IsMobilePhone,
  IsMongoId,
  IsMultibyte,
  IsNegative,
  IsNotEmpty,
  IsNotEmptyObject,
  IsNotIn,
  IsNullable,
  IsNumber,
  IsNumberString,
  IsObject,
  IsOctal,
  IsOptional,
  IsPassportNumber,
  IsPort,
  IsPositive,
  IsPostalCode,
  IsRFC3339,
  IsRgbColor,
  IsSemVer,
  IsSlug,
  IsString,
  IsStrongPassword,
  IsSurrogatePair,
  IsTaxId,
  IsTime,
  IsTimeZone,
  IsTuple,
  IsULID,
  IsUndefinable,
  IsUppercase,
  IsUrl,
  IsUUID,
  IsVariableWidth,
  IsVAT,
  Length,
  Matches,
  Max,
  MaxDate,
  MaxLength,
  Min,
  MinDate,
  MinLength,
  NotContains,
  NotEquals,
  NotMatches,
  Validate,
  ValidateBy,
  ValidateEach,
  ValidateIf,
  ValidateNested,
  ValidatePromise,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from '@kken94/class-validator';
import { defaultConverters, type SchemaConverter } from '@kken94/class-validator/json-schema';
import { Validator } from '@seriousme/openapi-schema-validator';
import { Body, Controller, Get, JsonController, Post, UploadedFile } from '../../src';
import { ResponseSchema, type OpenApiDocument } from '../../src/openapi';
import { documentOf } from '../utilities/openapi';

// The guide docs/openapi.md converts the document to OpenAPI 3.0 with a script and @apiture/openapi-down-convert, then with another
// script to what Amazon API Gateway imports. This spec runs the scripts of the guide and the converter on a document
// that every default converter of @kken94/class-validator/json-schema writes into, and checks the results against the
// schema of OpenAPI 3.0.

const GUIDE = readFileSync(join(__dirname, '..', '..', 'docs', 'openapi.md'), 'utf8');

/**
 * The JavaScript block of the guide whose first line names the script.
 */
function guideScript(name: string): string {
  const fence = '```js\n';
  const start = GUIDE.indexOf(`${fence}// ${name}:`);
  const end = GUIDE.indexOf('\n```', start + fence.length);
  if (start === -1 || end === -1) throw new Error(`The guide has no script ${name}.`);
  return GUIDE.slice(start + fence.length, end + 1);
}

/**
 * The document that a script of the guide writes from another.
 */
function runReadmeScript(name: string, document: object): Record<string, unknown> {
  const folder = mkdtempSync(join(tmpdir(), 'openapi-'));
  try {
    const script = join(folder, name);
    writeFileSync(script, guideScript(name));
    writeFileSync(join(folder, 'input.json'), JSON.stringify(document));
    execFileSync(process.execPath, [script, join(folder, 'input.json'), join(folder, 'output.json')]);
    return JSON.parse(readFileSync(join(folder, 'output.json'), 'utf8')) as Record<string, unknown>;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * The document in OpenAPI 3.0: the script of the guide, then the converter. The converter clones the document with
 * node:v8, whose objects come from another realm than those of the test: JSON gives them the prototypes of the test.
 */
function toOpenApi30(document: OpenApiDocument): OpenApiDocument {
  const prepared = runReadmeScript('prepare-openapi-3.0.mjs', document);
  return JSON.parse(JSON.stringify(new Converter(prepared).convert())) as OpenApiDocument;
}

/**
 * A document in OpenAPI 3.0, as the script of the guide writes it for Amazon API Gateway.
 */
function toApiGateway(document: object): OpenApiDocument {
  return runReadmeScript('prepare-api-gateway.mjs', document) as unknown as OpenApiDocument;
}

const Color = { Red: 'red', Green: 'green' } as const;

class AddressDto {
  @IsString()
  street: string;
}

class Cat {
  @IsString()
  kind: string;
}

class Dog {
  @IsString()
  kind: string;
}

@ValidatorConstraint({ name: 'even' })
class EvenConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'number' && value % 2 === 0;
  }
}

const NEW_YEAR = new Date('2026-01-01T00:00:00.000Z');

// One property for each default converter, named after it, and a few more for the constructs that OpenAPI 3.0 lacks.
class EveryRuleDto {
  @Validate(EvenConstraint)
  customValidation: number;

  @ValidateNested()
  @Type(() => AddressDto)
  nestedValidation: AddressDto;

  @ValidatePromise()
  @IsString()
  promiseValidation: string;

  @ValidateIf((dto: EveryRuleDto) => dto.isString !== '')
  @IsString()
  conditionalValidation: string;

  @AllowIf((dto: EveryRuleDto) => dto.isString === '')
  @IsString()
  allowIf: string | null;

  @AnyOf([IsString(), [IsArray(), IsString({ each: true })]])
  anyOf: string | string[];

  @ValidateEach([IsArray(), IsInt({ each: true })])
  validateEach: number[][];

  @Allow()
  whitelistValidation: unknown;

  @IsDefined()
  isDefined: unknown;

  @IsOptional()
  @IsString()
  isOptional?: string;

  @IsNullable()
  @IsString()
  isNullable: string | null;

  @IsUndefinable()
  @IsString()
  isUndefinable?: string;

  @Equals(0)
  equals: number;

  @Equals(false)
  equalsFalse: boolean;

  @Equals('')
  equalsEmptyString: string;

  @Equals(null)
  equalsNull: null;

  @EqualsProperty('isString')
  equalsProperty: string;

  @NotEquals(0)
  notEquals: number;

  @IsEmpty()
  isEmpty: unknown;

  @IsNotEmpty()
  isNotEmpty: string;

  @IsIn(['a', 1, null])
  isIn: string | number | null;

  @IsNotIn(['x'])
  isNotIn: string;

  @IsLatitude()
  isLatitude: number;

  @IsLongitude()
  isLongitude: number;

  @IsOptional()
  @IsLatitude()
  optionalLatitude?: number;

  @IsLatLong()
  isLatLong: string;

  @IsBoolean()
  isBoolean: boolean;

  @IsDate()
  @Type(() => Date)
  isDate: Date;

  @IsNumber()
  isNumber: number;

  @IsInt()
  isInt: number;

  @IsBigInt()
  @Type(() => BigInt)
  isBigInt: bigint;

  @IsString()
  isString: string;

  @IsArray()
  isArray: unknown[];

  @IsObject()
  isObject: object;

  @IsEnum(Color)
  isEnum: (typeof Color)[keyof typeof Color];

  @IsDivisibleBy(3)
  isDivisibleBy: number;

  @IsPositive()
  isPositive: number;

  @IsNegative()
  isNegative: number;

  @IsPositive()
  @Min(5)
  positiveFromFive: number;

  @IsNegative()
  @Max(-5)
  negativeUpToMinusFive: number;

  @Min(1)
  min: number;

  @Max(10)
  max: number;

  @MinDate(NEW_YEAR)
  @Type(() => Date)
  minDate: Date;

  @MaxDate(NEW_YEAR)
  @Type(() => Date)
  maxDate: Date;

  @Contains('x')
  contains: string;

  @NotContains('x')
  notContains: string;

  @IsAbaRouting()
  isAbaRouting: string;

  @IsAlpha()
  isAlpha: string;

  @IsAlphanumeric()
  isAlphanumeric: string;

  @IsAscii()
  isAscii: string;

  @IsBase32()
  isBase32: string;

  @IsBase58()
  isBase58: string;

  @IsBase64()
  isBase64: string;

  @IsBase64({ urlSafe: true })
  isBase64Url: string;

  @IsBIC()
  isBIC: string;

  @IsBooleanString()
  isBooleanString: string;

  @IsBtcAddress()
  isBtcAddress: string;

  @IsByteLength(1, 10)
  isByteLength: string;

  @IsCreditCard()
  isCreditCard: string;

  @IsCurrency()
  isCurrency: string;

  @IsDataURI()
  isDataURI: string;

  @IsDateString()
  isDateString: string;

  @IsOptional()
  @IsDateString()
  optionalDateString?: string;

  @IsDecimal()
  isDecimal: string;

  @IsEAN()
  isEAN: string;

  @IsEmail()
  isEmail: string;

  @IsEthereumAddress()
  isEthereumAddress: string;

  @IsFirebasePushId()
  IsFirebasePushId: string;

  @IsFQDN()
  isFqdn: string;

  @IsFullWidth()
  isFullWidth: string;

  @IsHalfWidth()
  isHalfWidth: string;

  @IsVariableWidth()
  isVariableWidth: string;

  @IsHash('sha256')
  isHash: string;

  @IsHexColor()
  isHexColor: string;

  @IsHexadecimal()
  isHexadecimal: string;

  @IsHSL()
  isHSL: string;

  @IsIBAN()
  isIBAN: string;

  @IsIdentityCard('IT')
  isIdentityCard: string;

  @IsIMEI()
  isIMEI: string;

  @IsIP()
  isIp: string;

  @IsIPRange()
  isIPRange: string;

  @IsISBN()
  isIsbn: string;

  @IsISIN()
  isIsin: string;

  @IsISO8601()
  isIso8601: string;

  @IsISO15924()
  isISO15924: string;

  @IsISO31661Alpha2()
  isISO31661Alpha2: string;

  @IsISO31661Alpha3()
  isISO31661Alpha3: string;

  @IsISO31661Numeric()
  isISO31661Numeric: string;

  @IsISO4217CurrencyCode()
  isISO4217CurrencyCode: string;

  @IsISO6391()
  isISO6391: string;

  @IsISRC()
  isISRC: string;

  @IsISSN()
  isISSN: string;

  @IsJSON()
  isJson: string;

  @IsJWT()
  isJwt: string;

  @IsLocale()
  isLocale: string;

  @IsLowercase()
  isLowercase: string;

  @IsLuhnNumber()
  isLuhnNumber: string;

  @IsMACAddress()
  isMacAddress: string;

  @IsMagnetURI()
  isMagnetURI: string;

  @IsMailtoURI()
  isMailtoURI: string;

  @IsMilitaryTime()
  isMilitaryTime: string;

  @IsMimeType()
  isMimeType: string;

  @IsMobilePhone()
  isMobilePhone: string;

  @IsMongoId()
  isMongoId: string;

  @IsMultibyte()
  isMultibyte: string;

  @IsNumberString()
  isNumberString: string;

  @IsOctal()
  isOctal: string;

  @IsPassportNumber('IT')
  isPassportNumber: string;

  // IsPhoneNumber() lives in the phone entry, which needs libphonenumber-js: a rule of the same name stands for it.
  @ValidateBy({ name: 'isPhoneNumber', validator: { validate: value => typeof value === 'string' } })
  isPhoneNumber: string;

  @IsPort()
  isPort: string;

  @IsPostalCode('IT')
  isPostalCode: string;

  @IsRFC3339()
  isRFC3339: string;

  @IsRgbColor()
  isRgbColor: string;

  @IsSemVer()
  isSemVer: string;

  @IsSlug()
  isSlug: string;

  @IsStrongPassword()
  isStrongPassword: string;

  @IsSurrogatePair()
  isSurrogatePair: string;

  @IsTaxId('it-IT')
  isTaxId: string;

  @IsTime()
  isTime: string;

  @IsTimeZone()
  isTimeZone: string;

  @IsULID()
  isULID: string;

  @IsUppercase()
  isUppercase: string;

  @IsUrl()
  isUrl: string;

  @IsUUID()
  isUuid: string;

  @IsVAT('IT')
  isVAT: string;

  @Length(1, 5)
  isLength: string;

  @MinLength(1)
  minLength: string;

  @MaxLength(5)
  maxLength: string;

  @Matches(/^a/)
  matches: string;

  @NotMatches(/^a/)
  notMatches: string;

  @IsNotEmptyObject()
  isNotEmptyObject: object;

  @IsInstance(AddressDto)
  isInstance: AddressDto;

  @ArrayContains([0])
  arrayContains: number[];

  @ArrayContains([1, 'one'])
  arrayContainsTwo: unknown[];

  @ArrayNotContains([0])
  arrayNotContains: number[];

  @ArrayNotEmpty()
  arrayNotEmpty: number[];

  @ArrayMinSize(1)
  arrayMinSize: number[];

  @ArrayMaxSize(5)
  arrayMaxSize: number[];

  @ArrayUnique()
  arrayUnique: number[];

  @IsTuple([IsNumber(), [IsOptional(), IsString()]])
  isTuple: [number, (string | null)?];

  @IsOptional()
  @IsTuple([IsNumber(), IsNumber()])
  optionalTuple?: [number, number];

  @IsOptional()
  @ValidateNested()
  @Type(() => AddressDto)
  optionalAddress?: AddressDto;

  @ValidateNested()
  @Type(() => Object, {
    discriminator: {
      property: 'kind',
      subTypes: [
        { value: Cat, name: 'cat' },
        { value: Dog, name: 'dog' },
      ],
    },
  })
  pet: Cat | Dog;

  // A property named after a keyword that the script rewrites, as contains above.
  @IsString()
  type: string;
}

@JsonController('/rules')
class RuleController {
  @Post('/')
  @ResponseSchema(EveryRuleDto, { statusCode: 201 })
  create(@Body() body: EveryRuleDto) {
    return body;
  }

  @Post('/upload')
  upload(@UploadedFile('file', { required: true }) file: unknown) {
    return file;
  }
}

@Controller('/pages')
class PageController {
  @Get('/')
  page() {
    return '<p>Page</p>';
  }
}

describe('the conversion of the document to OpenAPI 3.0', () => {
  const used = new Set<string>();
  let document: OpenApiDocument;

  beforeAll(async () => {
    // The default converters, recording which of them the document needs.
    const recording = Object.fromEntries(
      Object.entries(defaultConverters).map(([key, converter]) => {
        const recorded: SchemaConverter = (...args) => {
          used.add(key);
          return typeof converter === 'function' ? converter(...args) : converter;
        };
        return [key, recorded];
      }),
    );
    document = await documentOf(
      { controllers: [RuleController, PageController] },
      { schemas: { additionalConverters: recording } },
    );
  });

  it('starts from a document that every default converter writes into', () => {
    // The rules of @ValidateObject() compare properties, which JSON Schema cannot express: the generator never lists
    // them with the rules of properties, so their converter is the only one that no document calls.
    expect(Object.keys(defaultConverters).filter(key => !used.has(key))).toEqual(['objectValidation']);
  });

  it('needs the script: the converter alone stops at the encodings that are not base64', () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(() => new Converter(document).convert()).toThrow('Cannot down convert this OpenAPI definition.');
      expect(errors).toHaveBeenCalledWith('Error: Unable to down-convert contentEncoding: base32');
    } finally {
      errors.mockRestore();
    }
  });

  it('gives a valid OpenAPI 3.0 document with the script of the guide, then the converter', async () => {
    const result = toOpenApi30(document);
    const validation = await new Validator().validate(structuredClone(result) as unknown as Record<string, unknown>);

    expect(result.openapi).toBe('3.0.3');
    expect(validation.errors ?? []).toEqual([]);
    expect(validation.valid).toBe(true);
  });

  it('rewrites each construct that OpenAPI 3.0 lacks', () => {
    const result = toOpenApi30(document);
    const properties = result.components?.schemas?.EveryRuleDto?.properties ?? {};

    expect(properties.isDefined).toEqual({});
    expect(properties.isOptional).toEqual({ type: 'string', nullable: true });
    expect(properties.isNullable).toEqual({ type: 'string', nullable: true });
    expect(properties.isUndefinable).toEqual({ type: 'string' });
    expect(properties.equalsProperty).toEqual({ type: 'string' });
    expect(properties.isIn).toEqual({
      enum: ['a', 1, null],
      nullable: true,
      anyOf: [{ type: 'string' }, { type: 'integer' }],
    });
    expect(properties.isLatitude).toEqual({
      minimum: -90,
      maximum: 90,
      anyOf: [{ type: 'number' }, { type: 'string' }],
    });
    expect(properties.optionalAddress).toEqual({
      nullable: true,
      type: 'object',
      allOf: [{ $ref: '#/components/schemas/AddressDto' }],
    });
    expect(properties.optionalDateString).toEqual({
      nullable: true,
      type: 'string',
      anyOf: [{ format: 'date' }, { format: 'date-time' }],
    });
    expect(properties.equals).toEqual({ type: 'integer', enum: [0] });
    expect(properties.equalsFalse).toEqual({ type: 'boolean', enum: [false] });
    expect(properties.equalsEmptyString).toEqual({ type: 'string', enum: [''] });
    expect(properties.equalsNull).toEqual({ enum: [null], nullable: true });
    expect(properties.notEquals).toEqual({ not: { enum: [0] } });
    expect(properties.isPositive).toEqual({ type: 'number', exclusiveMinimum: true, minimum: 0 });
    expect(properties.isNegative).toEqual({ type: 'number', exclusiveMaximum: true, maximum: 0 });
    expect(properties.positiveFromFive).toEqual({ type: 'number', minimum: 5 });
    expect(properties.negativeUpToMinusFive).toEqual({ type: 'number', maximum: -5 });
    expect(properties.isBase64).toEqual({ type: 'string', format: 'byte' });
    expect(properties.isBase64Url).toEqual({ type: 'string' });
    expect(properties.isBase32).toEqual({ type: 'string' });
    expect(properties.isJson).toEqual({ type: 'string' });
    expect(properties.arrayContains).toEqual({ type: 'array' });
    expect(properties.arrayContainsTwo).toEqual({ type: 'array', allOf: [{}, {}] });
    // The length of a tuple stays, and each item is of any of its positions.
    expect(properties.isTuple).toEqual({
      type: 'array',
      items: { anyOf: [{ type: 'number' }, { type: 'string', nullable: true }] },
      minItems: 1,
      maxItems: 2,
    });
    expect(properties.optionalTuple).toEqual({
      type: 'array',
      nullable: true,
      items: { anyOf: [{ type: 'number' }, { type: 'number' }] },
      minItems: 2,
      maxItems: 2,
    });
    expect(properties.contains).toEqual({ type: 'string', pattern: 'x' });
    expect(properties.type).toEqual({ type: 'string' });
  });

  it('keeps the bytes of an upload, and the problem details of the errors', () => {
    const result = toOpenApi30(document);
    const upload = result.paths?.['/rules/upload']?.post;
    const pages = result.paths?.['/pages/']?.get;

    expect(upload?.requestBody).toEqual({
      content: {
        'multipart/form-data': {
          schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } }, required: ['file'] },
          encoding: { file: { contentType: 'application/octet-stream' } },
        },
      },
      required: true,
    });
    expect(upload?.responses?.['4XX']).toEqual({
      description: 'Client error',
      content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/ProblemDetails' } } },
    });
    expect(pages?.responses?.['5XX']).toEqual({
      description: 'Server error',
      content: { 'text/plain': { schema: { type: 'string' } } },
    });
    expect(result.components?.schemas?.ProblemDetails).toEqual(document.components?.schemas?.ProblemDetails);
  });

  describe('and the script for Amazon API Gateway', () => {
    it('gives a valid OpenAPI 3.0 document without the keywords that the import does not support', async () => {
      const result = toApiGateway(toOpenApi30(document));
      const validation = await new Validator().validate(structuredClone(result) as unknown as Record<string, unknown>);

      expect(validation.errors ?? []).toEqual([]);
      expect(validation.valid).toBe(true);
      // No property of the document has the name of one of them.
      expect(JSON.stringify(result)).not.toMatch(
        /"(default|deprecated|discriminator|example|examples|exclusiveMinimum|nullable|readOnly)":/,
      );
    });

    it('leaves in the schemas what the server accepts', () => {
      const result = toApiGateway(toOpenApi30(document));
      const properties = result.components?.schemas?.EveryRuleDto?.properties ?? {};

      expect(properties.isString).toEqual({ type: 'string' });
      expect(properties.isOptional).toEqual({});
      expect(properties.isNullable).toEqual({});
      expect(properties.isIn).toEqual({});
      expect(properties.equalsNull).toEqual({});
      expect(properties.optionalLatitude).toEqual({ minimum: -90, maximum: 90 });
      expect(properties.isLatitude).toEqual({
        minimum: -90,
        maximum: 90,
        anyOf: [{ type: 'number' }, { type: 'string' }],
      });
      expect(properties.nestedValidation).toEqual({ $ref: '#/components/schemas/AddressDto' });
      expect(properties.optionalAddress).toEqual({});
      expect(properties.pet).toEqual({});
      expect(properties.notEquals).toEqual({ not: { enum: [0] } });
      expect(properties.isPositive).toEqual({ type: 'number', minimum: 0 });
      expect(properties.isNegative).toEqual({ type: 'number', exclusiveMaximum: true, maximum: 0 });
    });

    it('keeps the responses of one status, and their schemas of an object', () => {
      const result = toApiGateway(toOpenApi30(document));
      const rules = result.paths?.['/rules/']?.post;

      expect(rules?.responses).toEqual({
        200: { description: 'OK', content: { 'application/json': {} } },
        201: {
          description: 'Created',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/EveryRuleDto' } } },
        },
      });
      expect(rules?.requestBody).toEqual({
        content: { 'application/json': { schema: { $ref: '#/components/schemas/EveryRuleDto' } } },
        required: false,
      });
    });

    it('takes a keyword for one only where it is one, not among names and data', () => {
      const integration = { type: 'mock', default: { nullable: true } };
      const servers = [{ url: 'https://{stage}.example.com', variables: { stage: { default: 'dev' } } }];
      const scheme = { type: 'apiKey', in: 'header', name: 'x-api-key' };

      const result = toApiGateway({
        openapi: '3.0.3',
        info: { title: 'Shop', version: '1.0.0' },
        servers,
        paths: {
          '/orders/{id}': {
            summary: 'One order',
            parameters: [
              { name: 'id', in: 'path', required: true, example: 7, schema: { type: 'integer', format: 'int64' } },
            ],
            get: {
              deprecated: true,
              security: [{ example: [] }],
              responses: {
                200: {
                  description: 'OK',
                  headers: { example: { deprecated: true, schema: { type: 'string', default: 'a' } } },
                  content: {
                    'application/json': { schema: { $ref: '#/components/schemas/Order' }, examples: { one: {} } },
                    'application/xml': { schema: { type: 'object', properties: { default: { readOnly: true } } } },
                    'text/csv': { schema: { type: 'array', items: { type: 'string', example: 'a' } } },
                    'text/plain': { schema: { type: 'string' } },
                    'text/html': { schema: { type: 'string', nullable: true } },
                  },
                },
                default: { description: 'Default response' },
              },
              'x-amazon-apigateway-integration': integration,
            },
          },
        },
        components: {
          securitySchemes: { example: scheme },
          schemas: {
            Order: {
              type: 'object',
              required: ['default'],
              properties: {
                default: { type: 'string', format: 'date', default: 'a', readOnly: true },
                example: { type: 'number', format: 'decimal', minimum: 0, exclusiveMinimum: true },
                nullable: { type: 'string', nullable: true, enum: ['a', null], minLength: 1 },
                enum: { enum: [{ default: 1 }] },
              },
              additionalProperties: false,
            },
            Compositions: {
              allOf: [{ type: 'number', format: 'int32' }, { minimum: 1 }],
              anyOf: [{ type: 'string', nullable: true }, { type: 'number' }],
              oneOf: [{ maximum: 5 }, { minimum: 9 }],
              not: { enum: [7] },
            },
            LessStrict: {
              oneOf: [{ minimum: 0, exclusiveMinimum: true }, { maximum: 0 }],
              not: { type: 'string', nullable: true },
            },
            References: {
              description: 'An order, in five ways',
              allOf: [{ $ref: '#/components/schemas/Order' }],
              anyOf: [{ type: 'object', properties: { order: { $ref: '#/components/schemas/Order' } } }],
              oneOf: [{ $ref: '#/components/schemas/Order' }],
              not: { $ref: '#/components/schemas/Order' },
              items: { $ref: '#/components/schemas/Order' },
              discriminator: { propertyName: 'default' },
            },
          },
        },
      });

      expect(result).toEqual({
        openapi: '3.0.3',
        info: { title: 'Shop', version: '1.0.0' },
        servers,
        paths: {
          '/orders/{id}': {
            summary: 'One order',
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
            get: {
              security: [{ example: [] }],
              responses: {
                200: {
                  description: 'OK',
                  headers: { example: { schema: { type: 'string' } } },
                  content: {
                    'application/json': { schema: { $ref: '#/components/schemas/Order' } },
                    'application/xml': { schema: { type: 'object', properties: { default: {} } } },
                    'text/csv': { schema: { type: 'array', items: { type: 'string' } } },
                    'text/plain': {},
                    'text/html': {},
                  },
                },
              },
              'x-amazon-apigateway-integration': integration,
            },
          },
        },
        components: {
          securitySchemes: { example: scheme },
          schemas: {
            Order: {
              type: 'object',
              required: ['default'],
              properties: {
                default: { type: 'string', format: 'date' },
                example: { type: 'number', minimum: 0 },
                nullable: { minLength: 1 },
                enum: { enum: [{ default: 1 }] },
              },
              additionalProperties: false,
            },
            Compositions: {
              allOf: [{ type: 'number' }, { minimum: 1 }],
              anyOf: [{}, { type: 'number' }],
              oneOf: [{ maximum: 5 }, { minimum: 9 }],
              not: { enum: [7] },
            },
            LessStrict: {},
            References: {
              description: 'An order, in five ways',
              items: { $ref: '#/components/schemas/Order' },
            },
          },
        },
      });
    });
  });
});
