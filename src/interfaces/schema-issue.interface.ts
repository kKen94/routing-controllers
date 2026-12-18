/**
 * An issue of a Standard Schema validator, as the error responses give it: an item of the `errors` of a
 * `ParamSchemaError`.
 */
export interface SchemaIssue {
  /**
   * The keys from the value of the parameter to the part that has the issue, such as `['address', 'city']` or
   * `['items', 0]`: the names of properties and keys as strings, the indexes of lists as numbers. Empty for the value
   * itself.
   */
  path: (string | number)[];

  /**
   * The message of the validator, or `'is invalid'` for the headers, the cookies, the session and the state, whose
   * values the error responses leave out: a library may quote the value in its message.
   */
  message: string;
}
