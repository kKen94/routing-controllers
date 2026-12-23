import { ContentType, Controller, Get, getMetadataArgsStorage, Header, HttpCode, JsonController } from '../../src';
import type { ResponsesObject } from '../../src/openapi';
import { documentOf, JSON_ERROR_RESPONSES, operationsById, TEXT_ERROR_RESPONSES } from '../utilities/openapi';

// The tests of routing-controllers-openapi 5.0.1's responses.test.ts, on the API and the OpenAPI 3.1 output of the
// port. A 204 response now has no content.

describe('responses', () => {
  let responses: ResponsesObject[];

  beforeEach(async () => {
    getMetadataArgsStorage().reset();

    // 5.0.1 had both actions of each controller on one path, which answers only one of them.
    @Controller('/default-controller')
    class DefaultController {
      @Get('/')
      getDefault() {
        return;
      }

      @Get('/cvs')
      @ContentType('text/cvs')
      @HttpCode(201)
      getCVS() {
        return;
      }
    }

    @JsonController('/json-controller')
    class JSONController {
      @Get('/')
      getDefault() {
        return;
      }

      @Get('/plain')
      @ContentType('text/plain')
      @HttpCode(204)
      getPlain() {
        return;
      }
    }

    const document = await documentOf({ controllers: [DefaultController, JSONController] });
    responses = Object.values(operationsById(document)).map(operation => operation.responses ?? {});
  });

  it('sets success status code to 200 by default', () => {
    expect(responses[0]).toMatchObject({ '200': expect.any(Object) });
    expect(responses[2]).toMatchObject({ '200': expect.any(Object) });
  });

  it('overrides success status code as per @HttpCode decorator', () => {
    expect(responses[1]).toMatchObject({ '201': expect.any(Object) });
    expect(responses[3]).toMatchObject({ '204': expect.any(Object) });
  });

  it('sets default content type as per controller class type', () => {
    expect(responses[0]).toMatchObject({
      '200': { content: { 'text/html; charset=utf-8': {} } },
    });
    expect(responses[2]).toMatchObject({
      '200': { content: { 'application/json': {} } },
    });
  });

  it('overrides content type as per @ContentType decorator', () => {
    expect(responses[1]).toMatchObject({
      '201': { content: { 'text/cvs': {} } },
    });
    // A 204 response has no content, whatever its type.
    expect(responses[3]).toMatchObject({ '204': { description: 'No Content' } });
  });

  it('takes the content type from a @Header() too, whatever the letter case of its name', async () => {
    getMetadataArgsStorage().reset();

    @Controller('/text')
    class TextController {
      @Get('/json')
      @Header('content-type', 'application/json')
      json() {
        return [];
      }
    }

    @JsonController('/json')
    class JsonHeaderController {
      @Get('/csv')
      @Header('Content-Type', 'text/csv')
      csv() {
        return 'a,b';
      }
    }

    const document = await documentOf({ controllers: [TextController, JsonHeaderController] });
    const [json, csv] = Object.values(operationsById(document)).map(operation => operation.responses);
    expect(json).toEqual({
      '200': expect.objectContaining({ content: { 'application/json': {} } }),
      ...JSON_ERROR_RESPONSES,
    });
    expect(csv).toEqual({ '200': expect.objectContaining({ content: { 'text/csv': {} } }), ...JSON_ERROR_RESPONSES });
  });

  it('describes the errors of a JSON controller as problem details, whatever @ContentType says of its responses', () => {
    expect(responses[1]).toMatchObject(TEXT_ERROR_RESPONSES);
    expect(responses[3]).toEqual({ '204': { description: 'No Content' }, ...JSON_ERROR_RESPONSES });
  });
});
