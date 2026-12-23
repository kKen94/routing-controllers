import {
  type ClassTransformOptions,
  defaultMetadataStorage,
  type PlainPlace,
  TransformationType,
} from '@kken94/class-transformer';
import { getMetadataStorage, type ValidationMetadata, type ValidatorOptions } from '@kken94/class-validator';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import { getDesignType } from './design-types.util.js';
import { type StringForm, stringFormOf } from './string-form.util.js';

/**
 * The names of the properties of a class in its plain objects.
 */
export interface PlainNames {
  /**
   * The properties that have rules or an `@Expose()`.
   */
  readonly properties: readonly string[];

  /**
   * Where a property is in the plain objects; undefined when the transformation leaves it out.
   */
  placeOf(property: string): PlainPlace | undefined;

  /**
   * The property whose value is at a path of keys, the outermost first, if any.
   */
  propertyAt(path: readonly string[]): string | undefined;

  /**
   * Whether the places of some properties are further inside a path, as `['page', 'size']` is inside `['page']`.
   */
  leadsInside(path: readonly string[]): boolean;

  /**
   * The rules of a property, those of every group.
   */
  rulesOf(property: string): readonly ValidationMetadata[];

  /**
   * What the string of a property holds in a request, by its declared type, its rules and its decorators.
   */
  stringFormOf(property: string): StringForm;
}

/**
 * The names of every class in the plain objects of one transformation.
 */
export interface ClassNames {
  /**
   * Gives the names of a class.
   */
  of(cls: AnyClass): PlainNames;

  /**
   * The options that make class-validator name the properties as the plain object does, and leave out those that have
   * no place in it: those that the input does not read, or that did not go out.
   */
  readonly validation: Required<Pick<ValidatorOptions, 'propertyPath' | 'properties'>>;
}

/**
 * Which plain objects have the names: those that a client writes, or those that the server wrote.
 */
type Direction = 'input' | 'output';

/**
 * The options of a transformation that leaves each property under its own name, for values that class-transformer
 * neither builds nor writes.
 */
export const OWN_NAMES: ClassTransformOptions = { ignoreDecorators: true };

const DEFAULT_OPTIONS: ClassTransformOptions = {};

/**
 * The names found so far, by the options of the transformation. Those come from the application, never from a request.
 */
const known: Record<Direction, WeakMap<ClassTransformOptions, ClassNames>> = {
  input: new WeakMap(),
  output: new WeakMap(),
};

/**
 * The names of the classes in the plain objects that `plainToInstance` reads, or that `instanceToPlain` writes, with
 * the options given.
 */
export function plainNames(direction: Direction, options: ClassTransformOptions = DEFAULT_OPTIONS): ClassNames {
  const names = known[direction].get(options) ?? classNamesOf(direction, options);
  known[direction].set(options, names);
  return names;
}

/**
 * The names of the classes in what the client sends for a parameter.
 */
export function namesOfParam(param: ParamMetadata): ClassNames {
  return plainNames('input', param.usesClassTransformer ? param.transformOptions : OWN_NAMES);
}

function classNamesOf(direction: Direction, options: ClassTransformOptions): ClassNames {
  const found = new WeakMap<AnyClass, PlainNames>();
  const of = (cls: AnyClass): PlainNames => {
    const names = found.get(cls) ?? plainNamesOf(cls, direction, options);
    found.set(cls, names);
    return names;
  };
  const isOutput = direction === 'output';
  const dropsNull = isOutput && options.exposeNullFields === false;
  return {
    of,
    validation: {
      propertyPath: (property, cls) => of(cls).placeOf(property)?.path ?? [],
      properties: (property, cls, object) => {
        const names = of(cls);
        const place = names.placeOf(property);
        if (place === undefined) return false;
        // What went out cannot tell a property that was left out, or was null, from one that has no value.
        const mayBeMissing = isOutput && (place.conditional || (dropsNull && names.rulesOf(property).some(isNullable)));
        return !mayBeMissing || Reflect.get(object, property) !== undefined;
      },
    },
  };
}

function plainNamesOf(cls: AnyClass, direction: Direction, options: ClassTransformOptions): PlainNames {
  const type = direction === 'output' ? TransformationType.CLASS_TO_PLAIN : TransformationType.PLAIN_TO_CLASS;
  const find = (property: string): PlainPlace | undefined =>
    defaultMetadataStorage.findPlainPlace(cls, property, type, options);
  const storage = getMetadataStorage();
  const rules = storage.groupByPropertyName(storage.getTargetValidationMetadatas(cls, false, false));
  const exposed = defaultMetadataStorage.getExposedMetadatas(cls).map(({ propertyName }) => propertyName);
  const places = new Map([...exposed, ...rules.keys()].map(property => [property, find(property)]));

  const placeOf = (property: string): PlainPlace | undefined => {
    if (places.has(property)) return places.get(property);
    try {
      return find(property);
    } catch {
      // Under a naming policy, a key that the client made up may take the name of a property: it is none itself.
      return undefined;
    }
  };

  const properties = new Map<string, string>();
  const inside = new Set<string>();
  for (const [property, place] of places) {
    if (place === undefined) continue;
    const at = JSON.stringify(place.path);
    // Several @Expose may give one name: the first property says how to read it.
    if (!properties.has(at)) properties.set(at, property);
    for (let length = 1; length < place.path.length; length++) {
      inside.add(JSON.stringify(place.path.slice(0, length)));
    }
  }
  const rulesOf = (property: string): readonly ValidationMetadata[] => rules.get(property) ?? [];
  return {
    properties: [...places.keys()],
    placeOf,
    rulesOf,
    stringFormOf: property => {
      const isTyped = defaultMetadataStorage.findDeclaredType(cls, property) !== undefined;
      const isMade = !isTyped && placeOf(property)?.transformed === true;
      return stringFormOf(getDesignType(cls.prototype as object, property), rulesOf(property), isMade);
    },
    leadsInside: path => inside.has(JSON.stringify(path)),
    propertyAt: path => {
      const at = JSON.stringify(path);
      const property = properties.get(at);
      const [key, ...others] = path;
      if (property !== undefined || key === undefined || others.length > 0) return property;
      // A property without a rule and without @Expose() has the name that the policy gives it, or its own.
      const other = options.namingPolicy?.toClass?.(key) ?? key;
      const place = placeOf(other);
      return place !== undefined && JSON.stringify(place.path) === at ? other : undefined;
    },
  };
}

function isNullable({ name, each }: ValidationMetadata): boolean {
  return name === 'isNullable' && !each;
}
