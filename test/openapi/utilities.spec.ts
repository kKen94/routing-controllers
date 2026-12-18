import { mergeValue } from '../../src/openapi/utils/merge.util';
import { danglingRefs, schemaRef } from '../../src/openapi/utils/references.util';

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

  describe('mergeValue', () => {
    it('adds parameters to an operation without any, and replaces parameters that are not a list', () => {
      expect(mergeValue({ summary: 'S' }, { parameters: [{ name: 'a', in: 'query' }] })).toEqual({
        summary: 'S',
        parameters: [{ name: 'a', in: 'query' }],
      });
      expect(mergeValue({ parameters: [{ name: 'a', in: 'query' }] }, { parameters: {} })).toEqual({ parameters: {} });
    });

    it('keeps a value that a patch leaves undefined', () => {
      expect(mergeValue({ summary: 'S', description: 'D' }, { description: undefined })).toEqual({
        summary: 'S',
        description: 'D',
      });
    });

    it('copies what it merges, so that a patch applied twice gives two documents of their own', () => {
      const patch = { tags: ['A'], responses: { '200': { description: 'OK' } } };

      const first = mergeValue({}, patch) as typeof patch;
      first.tags.push('B');
      first.responses['200'].description = 'Changed';

      expect(patch).toEqual({ tags: ['A'], responses: { '200': { description: 'OK' } } });
    });
  });
});
