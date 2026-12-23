import { type ClassTransformOptions, defaultMetadataStorage } from '@kken94/class-transformer';
import { getMetadataStorage, nestedClassesOf, type ValidatorOptions } from '@kken94/class-validator';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import { nameOf } from '../utils/class-name.util.js';
import { getDesignType, isApplicationClass } from '../utils/design-types.util.js';
import { plainNames } from '../utils/plain-names.util.js';

/**
 * What the values of the checked classes go through.
 */
interface ClassCheck {
  /**
   * Whether the instances are made of what a client sends, or of what the server sent.
   */
  readonly direction: 'input' | 'output';

  /**
   * The options of the transformation that makes them.
   */
  readonly transform: ClassTransformOptions | undefined;

  /**
   * The options of their validation; undefined when they are only built.
   */
  readonly validation: ValidatorOptions | undefined;

  /**
   * The problem of a class without validation rules, by its name: the class of the value itself when `role` is
   * undefined, else one that something in it leads to, such as `the class of Order.address`.
   */
  readonly noRules: (className: string, role: string | undefined) => string;
}

/**
 * The problems of a class that a value is validated against, a parameter or a response, and of the classes that it leads
 * to: no rules while forbidUnknownValues rejects such values, a `@ValidateNested()` property whose class
 * class-transformer cannot know, and the declarations that class-transformer would refuse for each value, with its text.
 */
export function findClassProblems(root: AnyClass, check: ClassCheck): string[] {
  const checker = new ClassChecker(check);
  checker.check(root);
  return checker.problems;
}

/**
 * Walks the classes that a class leads to, each once.
 */
class ClassChecker {
  readonly problems: string[] = [];
  private readonly options: ClassCheck;
  private readonly seen = new Set<AnyClass>();

  constructor(options: ClassCheck) {
    this.options = options;
  }

  /**
   * Checks a class. In place of one with a discriminator, those that it names are built and validated: the class itself
   * needs no rules, unless it is one of them.
   */
  check(cls: AnyClass, role?: string): void {
    if (this.seen.has(cls) || !isApplicationClass(cls)) return;
    this.seen.add(cls);
    const place = role === undefined ? nameOf(cls) : `${nameOf(cls)}, ${role}`;
    const subtypes = this.subtypesOf(place, cls);
    if (subtypes === undefined || subtypes.includes(cls)) this.checkRules(cls, place, role);
    for (const subtype of subtypes ?? []) {
      this.check(subtype, `a subtype of ${nameOf(cls)}${role === undefined ? '' : `, ${role}`}`);
    }
  }

  private checkRules(cls: AnyClass, place: string, role: string | undefined): void {
    const { direction, transform, validation, noRules } = this.options;
    try {
      plainNames(direction, transform).of(cls);
    } catch (error) {
      this.refuse(place, error);
    }
    const storage = getMetadataStorage();
    const rules = storage.getTargetValidationMetadatas(cls, false, false);
    const objectRules = storage.getTargetObjectValidationMetadatas(cls, false, false);
    const needsRules = validation !== undefined && validation.forbidUnknownValues !== false;
    if (needsRules && rules.length + objectRules.length === 0) this.problems.push(noRules(nameOf(cls), role));
    for (const [property, ofProperty] of storage.groupByPropertyName(rules)) {
      const nested = [...new Set(ofProperty.flatMap(rule => nestedClassesOf(rule)))];
      const classes = nested.flatMap(named => named ?? this.classesOf(cls, property));
      for (const nestedClass of classes) {
        this.check(nestedClass, `${classes.length > 1 ? 'a' : 'the'} class of ${nameOf(cls)}.${property}`);
      }
    }
  }

  /**
   * The classes that class-transformer builds for the value of a property that a rule validates as an object: those of
   * the discriminator of its `@Type`, else the class that its `@Type` names, else the one of the `targetMaps` option,
   * else, with `enableImplicitConversion`, the declared type. A type function that needs the value to choose gives no
   * class here, and is trusted.
   */
  private classesOf(cls: AnyClass, property: string): readonly AnyClass[] {
    const place = `${nameOf(cls)}.${property}`;
    const subtypes = this.subtypesOf(place, cls, property);
    if (subtypes !== undefined) return subtypes;
    const declared = defaultMetadataStorage.findDeclaredType(cls, property);
    if (declared !== undefined) {
      return declared.type !== undefined && isApplicationClass(declared.type) ? [declared.type] : [];
    }
    const undecorated = this.undecoratedClassOf(cls, property);
    if (undecorated !== undefined) return [undecorated];
    if (this.options.validation !== undefined) {
      this.problems.push(
        `${place} has @ValidateNested() but no class for its value, which would stay a plain object ` +
          `and fail or skip its validation: add @Type(() => TheClass) to ${place}.`,
      );
    }
    return [];
  }

  /**
   * The class that class-transformer builds for the value of a property without `@Type`, if any.
   */
  private undecoratedClassOf(cls: AnyClass, property: string): AnyClass | undefined {
    const { targetMaps, enableImplicitConversion } = this.options.transform ?? {};
    // As class-transformer reads them: every map of the class, the last that names the property winning, and only by
    // an own key, so that a property named toString never gets the function of Object.prototype as its class.
    if (targetMaps !== undefined) {
      return targetMaps
        .filter(map => map.target === cls && Object.hasOwn(map.properties, property))
        .map(map => map.properties[property])
        .findLast(mapped => mapped !== undefined) as AnyClass | undefined;
    }
    const declared = enableImplicitConversion === true ? getDesignType(cls.prototype as object, property) : undefined;
    return declared === Object || declared === Array || declared === Set || declared === Map ? undefined : declared;
  }

  /**
   * The classes that the discriminator of a class, or of the `@Type` of one of its properties, names, its fallback
   * included. Undefined without a discriminator.
   */
  private subtypesOf(place: string, cls: AnyClass, property?: string): readonly AnyClass[] | undefined {
    try {
      const discriminator = defaultMetadataStorage.findDiscriminator(cls, property);
      if (discriminator === undefined) return undefined;
      const { subTypes, fallback } = discriminator;
      const classes: AnyClass[] = subTypes.map(({ value }) => value);
      if (fallback !== undefined) classes.push(fallback);
      if (classes.length === 0) {
        // A class that extends the one with @Discriminator() is a subtype that the list lacks; the one with it is none.
        const isSubtype =
          property === undefined &&
          defaultMetadataStorage.findDiscriminator(Object.getPrototypeOf(cls) as AnyClass) !== undefined;
        const missing = isSubtype
          ? `subtype for this class: add ${nameOf(cls)}`
          : 'subtypes: add the classes of its values';
        this.problems.push(
          `${place}: the discriminator "${discriminator.property}" has no ${missing} to its subTypes.`,
        );
      }
      return classes;
    } catch (error) {
      this.refuse(place, error);
      return [];
    }
  }

  /**
   * Reports a declaration that class-transformer would refuse for each value.
   */
  private refuse(place: string, error: unknown): void {
    this.problems.push(`${place}: ${(error as Error).message}`);
  }
}
