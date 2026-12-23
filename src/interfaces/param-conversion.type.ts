/**
 * What the type of a parameter makes of its value, decided once when the metadata is built:
 * - `none`: the value as the request gives it, for parameters without a type and for runtime classes such as Buffer;
 * - `scalar`: String, Number, BigInt, Boolean or Date, to which string values are converted;
 * - `array`: an Array without a class for its items, which wraps a single value;
 * - `json`: Object, from an interface, `any`, `unknown` or `type: Object`, which parses string values as JSON;
 * - `class`: a class of the application, whose instance is built with class-transformer and validated;
 * - `class-array`: an array of such instances, each built and validated;
 * - `schema`: the value as the request gives it, validated by the Standard Schema validator of the `schema` option,
 *   whose output the action receives.
 */
export type ParamConversion = 'none' | 'scalar' | 'array' | 'json' | 'class' | 'class-array' | 'schema';
