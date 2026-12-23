/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

/**
 * The words of an identifier, split where lodash's startCase splits ASCII identifiers: `getOAuth2Token` gives get, O,
 * Auth, 2 and Token. Letters outside ASCII count as letters, and keep their accents.
 */
function words(identifier: string): string[] {
  return identifier
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2')
    .replace(/(\p{L})(\p{N})/gu, '$1 $2')
    .replace(/(\p{N})(\p{L})/gu, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(word => word !== '');
}

/**
 * The default summary of an operation, from the method of its action: `getUserByID` gives 'Get user by id'.
 */
export function summaryOf(method: string): string {
  const text = words(method).join(' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The default tag of the operations of a controller, from its class name without the Controller suffix:
 * `UserPostsController` gives 'User Posts'. A class whose name gives no word, such as `Controller`, gives its name.
 */
export function tagOf(controllerName: string): string {
  const tag = words(controllerName.replace(/Controller$/, ''))
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
  return tag === '' ? controllerName : tag;
}
