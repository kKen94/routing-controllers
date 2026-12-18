/**
 * A parameter that cannot be handled as declared, found when the server starts.
 */
export interface ParamProblem {
  /**
   * The controller class.
   */
  className: string;

  /**
   * The method of the action.
   */
  method: string;

  /**
   * The ancestor of the controller that declares the method, for an inherited action.
   */
  declaredIn?: string;

  /**
   * The index of the parameter in the method signature.
   */
  index: number;

  /**
   * The decorator as written in the code, such as `@QueryParam('limit')`.
   */
  decorator: string;

  /**
   * The cause, then the fix.
   */
  message: string;
}
