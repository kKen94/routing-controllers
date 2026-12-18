// mustache-express publishes no types: the template tests of Express call it once, as this declares.
declare module 'mustache-express' {
  import type { Application } from 'express';

  /** Creates the view engine of Express that renders Mustache templates. */
  function mustacheExpress(): Parameters<Application['engine']>[1];
  export = mustacheExpress;
}
