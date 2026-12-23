import type { AnyClass } from '../interfaces/class-constructor.type.js';

/**
 * The name of a class in a message.
 */
export function nameOf(cls: AnyClass | BigIntConstructor): string {
  return cls.name === '' ? 'an anonymous class' : cls.name;
}
