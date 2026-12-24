import { mergeValue } from '../../src/openapi/utils/merge.util';
import { danglingRefs, refsOf, schemaRef } from '../../src/openapi/utils/references.util';

describe('utilities of the openapi entry', () => {
  describe('schemaRef', () => {
    it('escapes a name as a JSON Pointer, then percent-encodes it where a URI needs it', () => {
      expect(schemaRef('UserDto')).toBe('#/components/schemas/UserDto');
      expect(schemaRef('a b/ü~')).toBe('#/components/schemas/a%20b~1%C3%BC~0');
    });
  });

  describe('danglingRefs', () => {
    const document = {
      components: { schemas: { 'a b/ü~': {}, UserDto: { properties: { $ref: { type: 'string' } } } } },
    };

    it('finds the references to parts of the document that it does not have', () => {
      expect(
        danglingRefs({
          ...document,
          paths: {
            '/a': {
              get: {
                responses: {
                  default: { $ref: '#/components/responses/Missing' },
                  '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/UserDto' } } } },
                },
              },
            },
          },
          'x-list': [{ $ref: '#/components/schemas/Missing' }, { $ref: schemaRef('a b/ü~') }],
        }),
      ).toEqual(['#/components/responses/Missing', '#/components/schemas/Missing']);
    });

    it('reads a malformed pointer as dangling', () => {
      expect(danglingRefs({ ...document, 'x-bad': { $ref: '#/components/schemas/%E0%A4%A' } })).toEqual([
        '#/components/schemas/%E0%A4%A',
      ]);
    });

    it('leaves data, names, other documents and anchors alone', () => {
      expect(
        danglingRefs({
          ...document,
          'x-data': {
            example: { $ref: '#/nowhere' },
            examples: [{ $ref: '#/nowhere' }],
            default: { $ref: '#/nowhere' },
            const: { $ref: '#/nowhere' },
            enum: [{ $ref: '#/nowhere' }],
          },
          'x-external': { $ref: 'other.json#/components/schemas/UserDto' },
          'x-anchor': { $ref: '#user' },
          // A $ref that is not a string is no reference, and what it holds is left alone.
          'x-malformed': { $ref: { $ref: '#/nowhere' } },
        }),
      ).toEqual([]);
    });
  });

  describe('refsOf', () => {
    // `default` is a keyword of data in a schema, whose references are no references, and a name in a map of names.
    it.each([
      'properties',
      'patternProperties',
      'dependentSchemas',
      '$defs',
      'paths',
      'webhooks',
      'responses',
      'schemas',
      'parameters',
      'requestBodies',
      'headers',
      'securitySchemes',
      'links',
      'callbacks',
      'pathItems',
      'content',
      'encoding',
    ])('takes the keys of %s for names', keyword => {
      expect(refsOf({ [keyword]: { default: { $ref: '#/a' } }, default: { $ref: '#/b' } })).toEqual(['#/a']);
    });
  });

  describe('mergeValue', () => {
    it('adds parameters to an operation without any, and replaces parameters that are not a list', () => {
      expect(mergeValue({ summary: 'S' }, { parameters: [{ name: 'a', in: 'query' }] })).toEqual({
        summary: 'S',
        parameters: [{ name: 'a', in: 'query' }],
      });
      expect(mergeValue({ parameters: [{ name: 'a', in: 'query' }] }, { parameters: {} })).toEqual({ parameters: {} });
    });

    it('gives a parameter the schema or the content of its patch, and keeps its own without them', () => {
      const parametersOf = (parameter: object, patch: object): unknown =>
        mergeValue(
          { parameters: [{ name: 'a', in: 'query', ...parameter }] },
          { parameters: [{ name: 'a', in: 'query', ...patch }] },
        );
      const merged = (parameter: object): unknown => ({ parameters: [{ name: 'a', in: 'query', ...parameter }] });
      const schema = { type: 'string' };
      const content = { 'application/json': { schema } };

      expect(parametersOf({ content }, { schema })).toEqual(merged({ schema }));
      expect(parametersOf({ schema }, { content })).toEqual(merged({ content }));
      expect(parametersOf({ schema }, { description: 'A' })).toEqual(merged({ schema, description: 'A' }));
      expect(parametersOf({ content }, { description: 'A' })).toEqual(merged({ content, description: 'A' }));
      // OpenAPI allows one of the two: a patch with both says so in the document, where its author sees it.
      expect(parametersOf({}, { schema, content })).toEqual(merged({ schema, content }));
    });

    it('tells the parameters apart by their location and name, and adds every reference', () => {
      const parameters = [{ name: 'a', in: 'query' }, { $ref: '#/components/parameters/Page' }, null];
      const patches = [
        { name: 'a', in: 'header' },
        { name: 'b', in: 'query' },
        { $ref: '#/components/parameters/Size' },
        null,
      ];

      expect(mergeValue({ parameters }, { parameters: patches })).toEqual({ parameters: [...parameters, ...patches] });
    });

    it('keeps a value that a patch leaves undefined', () => {
      expect(mergeValue({ summary: 'S', description: 'D' }, { description: undefined })).toEqual({
        summary: 'S',
        description: 'D',
      });
    });

    it('copies what it merges, so that a patch applied twice gives two documents of their own', () => {
      const patch = { tags: ['A'], responses: { '200': { description: 'OK' } } };

      const first = mergeValue({}, patch) as Partial<typeof patch>;
      first.tags?.push('B');
      delete first.responses;

      expect(patch).toEqual({ tags: ['A'], responses: { '200': { description: 'OK' } } });
    });
  });
});
