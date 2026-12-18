import type { ActionMetadata, AnyClass, RoutingControllersOptions } from '../../src';
import { MetadataBuilder } from '../../src/metadata-builder/metadata-builder';
import { defined } from './defined';

/**
 * Builds the metadata of a controller as the server does, and returns its actions, in the order of the class.
 */
export function actionsOf(controller: AnyClass, options: RoutingControllersOptions = {}): ActionMetadata[] {
  const [metadata] = new MetadataBuilder(options).buildControllerMetadata([controller]);
  return defined(metadata, `The metadata of ${controller.name}`).actions;
}
