import { ActionMetadata, ControllerMetadata, ParamMetadata } from '../../src';

// An ActionMetadata built outside the metadata builder, as a driver or a tool of the application can build one.

class ReportController {
  list(): string[] {
    return [];
  }
}

describe('ActionMetadata', () => {
  const controller = new ControllerMetadata({ target: ReportController, type: 'json' });

  it('has empty options when its metadata args have none, so that its parameters can be created', () => {
    const action = new ActionMetadata(controller, { target: ReportController, method: 'list', type: 'get' }, {});

    expect(action.options).toEqual({});
    const param = new ParamMetadata(action, {
      type: 'query',
      object: ReportController.prototype,
      method: 'list',
      index: 0,
      name: 'from',
    });
    expect(param.buildsInstance).toBe(true);
  });

  it('takes the options of its metadata args', () => {
    const action = new ActionMetadata(
      controller,
      { target: ReportController, method: 'list', type: 'get', options: { transformRequest: false } },
      {},
    );

    expect(action.options).toEqual({ transformRequest: false });
    const param = new ParamMetadata(action, {
      type: 'body',
      object: ReportController.prototype,
      method: 'list',
      index: 0,
    });
    expect(param.buildsInstance).toBe(false);
    expect(param.name).toBeUndefined();
  });
});
