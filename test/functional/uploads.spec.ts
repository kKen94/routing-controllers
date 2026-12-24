import { Body } from '../../src/decorators/body.decorator';
import { BodyParam } from '../../src/decorators/body-param.decorator';
import { BadRequestError } from '../../src/http-error/bad-request-error';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { UploadedFile } from '../../src/decorators/uploaded-file.decorator';
import { UploadedFiles } from '../../src/decorators/uploaded-files.decorator';
import { uploadDrivers } from '../utilities/drivers';
import { Listening, listen } from '../utilities/listen';
import { problem } from '../utilities/problems';

// Uploads on both drivers: one multer middleware per action receives every file parameter, and the
// faults of an upload are answered as 400 or 413 in the format of the action, a multipart body that cannot be read
// included. Uploads have default limits, which the options of a parameter change, a function of the request included.

const MIB = 1024 * 1024;

interface UploadedFileInfo {
  originalname: string;
  buffer: Buffer;
}

@JsonController('/uploads')
class UploadController {
  @Post('/two')
  two(@UploadedFile('first') first: UploadedFileInfo, @UploadedFile('second') second: UploadedFileInfo): unknown {
    return { first: first.originalname, second: second.originalname };
  }

  @Post('/mixed')
  mixed(
    @UploadedFile('avatar') avatar: UploadedFileInfo,
    @UploadedFiles('photos') photos: UploadedFileInfo[],
  ): unknown {
    return { avatar: avatar.originalname, photos: photos.map(photo => photo.originalname) };
  }

  @Post('/titled')
  titled(@UploadedFile('file') file: UploadedFileInfo, @BodyParam('title') title: string): unknown {
    return { file: file.originalname, title };
  }

  @Post('/optional')
  optional(@UploadedFiles('photos', { required: false }) photos: UploadedFileInfo[]): unknown {
    return { photos: photos.length };
  }

  @Post('/limited')
  limited(@UploadedFile('file', { options: { limits: { fileSize: 4 } } }) file: UploadedFileInfo): unknown {
    return { size: file.buffer.length };
  }

  @Post('/single')
  single(@UploadedFile('file') file: UploadedFileInfo): unknown {
    return { size: file.buffer.length };
  }

  @Post('/large')
  large(@UploadedFile('file', { options: { limits: { fileSize: 11 * MIB } } }) file: UploadedFileInfo): unknown {
    return { size: file.buffer.length };
  }

  @Post('/many')
  many(@UploadedFiles('photos', { options: { limits: { files: 20 } } }) photos: UploadedFileInfo[]): unknown {
    return { photos: photos.length };
  }

  // The length of the list that the field names make: `tags[4294967294]` alone makes one of four billion places, which
  // blocks the process for a minute when the application walks it.
  @Post('/fields')
  fields(@UploadedFile('file') file: UploadedFileInfo, @Body() body: FieldsBody): unknown {
    return { file: file.originalname, tags: body.tags?.length ?? 0 };
  }

  @Post('/lifted-fields')
  liftedFields(
    @UploadedFile('file', { options: { limits: { fieldNestingDepth: Infinity, fieldArrayIndexLimit: 1000 } } })
    file: UploadedFileInfo,
    @Body() body: FieldsBody,
  ): unknown {
    return { file: file.originalname, tags: body.tags?.length ?? 0 };
  }

  // The file filter of multer refuses a file with an error of the application, which goes on as it is.
  @Post('/filtered')
  filtered(
    @UploadedFile('file', {
      options: {
        fileFilter: (_request: unknown, _file: unknown, accept: (error: Error | null) => void): void => {
          accept(new BadRequestError('Only images are accepted.'));
        },
      },
    })
    file: UploadedFileInfo,
  ): unknown {
    return { size: file.buffer.length };
  }

  @Post('/limits-of-request')
  limitsOfRequest(
    @UploadedFile('file', { options: { limits: (): object => ({ fileSize: 5 }) } }) file: UploadedFileInfo,
    @Body() body: FieldsBody,
  ): unknown {
    return { size: file.buffer.length, tags: body.tags?.length ?? 0 };
  }
}

interface FieldsBody {
  tags?: unknown[];
}

function form(files: [field: string, name: string, content: string][]): FormData {
  const body = new FormData();
  for (const [field, name, content] of files) body.append(field, new Blob([content]), name);
  return body;
}

describe.each(uploadDrivers)('uploads on %s', (_driver, create) => {
  let server: Listening;

  beforeAll(async () => {
    server = await listen(create({ controllers: [UploadController], development: false }));
  });

  afterAll(() => server.close());

  function post(path: string, body: FormData): Promise<Response> {
    return fetch(`${server.url}/uploads${path}`, { method: 'POST', body });
  }

  it('gives each file parameter its own field', async () => {
    const response = await post(
      '/two',
      form([
        ['first', 'one.txt', 'one'],
        ['second', 'two.txt', 'two'],
      ]),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ first: 'one.txt', second: 'two.txt' });
  });

  it('takes a single file and a list of files in one request', async () => {
    const response = await post(
      '/mixed',
      form([
        ['avatar', 'me.png', 'me'],
        ['photos', 'a.png', 'a'],
        ['photos', 'b.png', 'b'],
      ]),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ avatar: 'me.png', photos: ['a.png', 'b.png'] });
  });

  it('gives an optional list without files an empty list', async () => {
    const response = await post('/optional', form([]));
    expect(await response.json()).toEqual({ photos: 0 });
  });

  it('answers a file over a limit with a 413', async () => {
    const response = await post('/limited', form([['file', 'big.txt', 'too big']]));
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({
      name: 'PayloadTooLargeError',
      detail: 'The upload is over a limit: File too large.',
    });
  });

  it('limits a file to 10 MiB by default', async () => {
    const atLimit = await post('/single', form([['file', 'ten.bin', 'x'.repeat(10 * MIB)]]));
    const overLimit = await post('/single', form([['file', 'big.bin', 'x'.repeat(10 * MIB + 1)]]));

    expect(atLimit.status).toBe(200);
    expect(await atLimit.json()).toEqual({ size: 10 * MIB });
    expect(overLimit.status).toBe(413);
    expect(await overLimit.json()).toMatchObject({ detail: 'The upload is over a limit: File too large.' });
  });

  it('lets the options of a parameter change a default limit', async () => {
    const response = await post('/large', form([['file', 'big.bin', 'x'.repeat(10 * MIB + 1)]]));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ size: 10 * MIB + 1 });
  });

  it('limits a list of files to 10 files by default', async () => {
    const photos = (count: number) =>
      form(Array.from({ length: count }, (_, index): [string, string, string] => ['photos', `${index}.png`, 'p']));

    const atLimit = await post('/optional', photos(10));
    const overLimit = await post('/optional', photos(11));
    const raised = await post('/many', photos(11));

    expect(await atLimit.json()).toEqual({ photos: 10 });
    expect(overLimit.status).toBe(413);
    expect(await overLimit.json()).toMatchObject({ detail: 'The upload is over a limit: Too many files.' });
    expect(await raised.json()).toEqual({ photos: 11 });
  });

  it('counts one file for a single file parameter in the default limit', async () => {
    const files = (count: number) =>
      form([
        ['avatar', 'me.png', 'me'],
        ...Array.from({ length: count }, (_, index): [string, string, string] => ['photos', `${index}.png`, 'p']),
      ]);

    const atLimit = await post('/mixed', files(10));
    const overLimit = await post('/mixed', files(11));

    expect(await atLimit.json()).toMatchObject({ avatar: 'me.png', photos: { length: 10 } });
    expect(overLimit.status).toBe(413);
    expect(await overLimit.json()).toMatchObject({ detail: 'The upload is over a limit: Too many files.' });
  });

  it('limits the fields that are not files to 100 by default', async () => {
    const body = form([['file', 'one.txt', 'one']]);
    for (let index = 0; index < 101; index++) body.append(`field${String(index)}`, 'value');

    const response = await post('/single', body);

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ detail: 'The upload is over a limit: Too many fields.' });
  });

  it('limits the parts to the files and the fields it takes, those that are neither included', async () => {
    const response = await fetch(`${server.url}/uploads/single`, {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=X' },
      body: `${'--X\r\nX-Note: neither\r\n\r\n\r\n'.repeat(200)}--X--\r\n`,
    });

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ detail: 'The upload is over a limit: Too many parts.' });
  });

  it('answers a file without a field name with a 400', async () => {
    const response = await fetch(`${server.url}/uploads/single`, {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=X' },
      body: '--X\r\nContent-Disposition: form-data; filename="one.txt"\r\n\r\none\r\n--X--\r\n',
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ detail: 'The upload is not valid: Field name missing.' });
  });

  it('answers a field name with an array index over 100 with a 400, before the list is made', async () => {
    const atLimit = form([['file', 'one.txt', 'one']]);
    atLimit.append('tags[100]', 'x');
    const overLimit = form([['file', 'one.txt', 'one']]);
    overLimit.append('tags[4294967294]', 'x');

    const accepted = await post('/fields', atLimit);
    const refused = await post('/fields', overLimit);

    expect(await accepted.json()).toEqual({ file: 'one.txt', tags: 101 });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual(
      problem(400, 'BadRequestError', 'The upload is not valid: Field name array index too large.'),
    );
  });

  it('answers a field name nested deeper than 5 levels with a 400', async () => {
    const atLimit = form([['file', 'one.txt', 'one']]);
    atLimit.append('a[b][c][d][e][f]', 'x');
    const overLimit = form([['file', 'one.txt', 'one']]);
    overLimit.append('a[b][c][d][e][f][g]', 'x');

    const accepted = await post('/fields', atLimit);
    const refused = await post('/fields', overLimit);

    expect(accepted.status).toBe(200);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual(
      problem(400, 'BadRequestError', 'The upload is not valid: Field name nesting too deep.'),
    );
  });

  it('lets the options of a parameter change the limits of the field names', async () => {
    const body = form([['file', 'one.txt', 'one']]);
    body.append('tags[999]', 'x');
    body.append('a[b][c][d][e][f][g]', 'x');

    const response = await post('/lifted-fields', body);

    expect(await response.json()).toEqual({ file: 'one.txt', tags: 1000 });
  });

  it('takes limits given as a function of the request', async () => {
    const small = await post('/limits-of-request', form([['file', 'small.txt', '12345']]));
    const large = await post('/limits-of-request', form([['file', 'large.txt', 'x'.repeat(100)]]));

    expect(await small.json()).toEqual({ size: 5, tags: 0 });
    expect(large.status).toBe(413);
    expect(await large.json()).toMatchObject({ detail: 'The upload is over a limit: File too large.' });
  });

  it('gives the limits that a function of the request returns the defaults', async () => {
    const body = form([['file', 'small.txt', '1']]);
    body.append('tags[4294967294]', 'x');

    const response = await post('/limits-of-request', body);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      detail: 'The upload is not valid: Field name array index too large.',
    });
  });

  it('answers a file in an unexpected field with a 400', async () => {
    const response = await post('/two', form([['third', 'three.txt', 'three']]));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      name: 'BadRequestError',
      detail: 'The upload is not valid: Unexpected file field.',
    });
  });

  it('takes the field of a body parameter as a text, and answers a file there with a 400', async () => {
    const titled = form([['file', 'one.txt', 'one']]);
    titled.append('title', 'One');
    const response = await post('/titled', titled);
    expect([response.status, await response.json()]).toEqual([200, { file: 'one.txt', title: 'One' }]);

    const refused = await post('/titled', form([['title', 'title.txt', 'One']]));
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ detail: 'The upload is not valid: Unexpected file field.' });
  });

  // A client fault, such as a body cut short, is a 400: busboy, which multer runs, fails with a fixed message.
  it.each([
    [
      'a body that ends before its closing boundary',
      'multipart/form-data; boundary=X',
      '--X\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\nContent-Type: text/plain\r\n\r\nhello',
      'Unexpected end of form',
    ],
    ['a body without any part', 'multipart/form-data; boundary=X', '', 'Unexpected end of form'],
    [
      'a part whose header is malformed',
      'multipart/form-data; boundary=X',
      `--X\r\n${'x'.repeat(20000)}\r\n\r\nhello\r\n--X--\r\n`,
      'Malformed part header',
    ],
    ['a content type without a boundary', 'multipart/form-data', '--X--\r\n', 'Multipart: Boundary not found'],
    ['a content type with a stray space', 'multipart/form-data; boundary =X', '--X--\r\n', 'Malformed content type'],
  ])('answers %s with a 400', async (_label, contentType, body, reason) => {
    const response = await fetch(`${server.url}/uploads/single`, {
      method: 'POST',
      headers: { 'content-type': contentType },
      body,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(problem(400, 'BadRequestError', `The upload is not valid: ${reason}.`));
  });

  it('answers the error of a file filter as it is', async () => {
    const response = await post('/filtered', form([['file', 'notes.txt', 'notes']]));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(problem(400, 'BadRequestError', 'Only images are accepted.'));
  });

  it('answers a second file for a single file parameter with a 400', async () => {
    const response = await post(
      '/two',
      form([
        ['first', 'one.txt', 'one'],
        ['first', 'again.txt', 'again'],
      ]),
    );
    expect(response.status).toBe(400);
  });
});
