const test = require('node:test');
const assert = require('node:assert');

process.env.CLOUDINARY_CLOUD_NAME = 'sm-brand-test';

const PRODUCT_ID = '507f1f77bcf86cd799439011';
const CLOUD_NAME = 'sm-brand-test';
const PUBLIC_ID = 'sm-brand/products/sm-601-pro-1700000000000';
const IMAGE_URL = `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v1700000000/${PUBLIC_ID}.jpg`;

const state = {
  existing: null,
  deleted: null,
  references: 0,
  events: [],
  filters: [],
  destroyed: [],
  destroyThrows: false,
  destroyResult: 'ok',
  configured: true,
  nextError: null
};

function stubModule(relativePath, exports) {
  const filename = require.resolve(relativePath);
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

stubModule('../src/config/cloudinary', {
  config: () => {},
  isConfigured: () => state.configured,
  uploader: {
    destroy: async (publicId, options) => {
      state.events.push('destroy');
      state.destroyed.push({ publicId, options });
      if (state.destroyThrows) throw new Error('provider exploded for sm-brand-test');
      return { result: state.destroyResult };
    }
  }
});

stubModule('../src/models/Product', {
  findById: async () => {
    state.events.push('db-find');
    return state.existing;
  },
  findByIdAndDelete: async () => {
    state.events.push('db-delete');
    return state.deleted;
  },
  countDocuments: async (filter) => {
    state.events.push('count');
    state.filters.push(filter);
    return state.references;
  }
});

const { extractPublicId, PRODUCT_IMAGE_FOLDER } = require('../src/utils/media');
const productController = require('../src/controllers/productController');

function createResponse() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    }
  };
  return res;
}

function nextHandler() {
  return (err) => {
    state.nextError = err;
  };
}

function resetState() {
  state.existing = null;
  state.deleted = null;
  state.references = 0;
  state.events = [];
  state.filters = [];
  state.destroyed = [];
  state.destroyThrows = false;
  state.destroyResult = 'ok';
  state.configured = true;
  state.nextError = null;
}

function makeProduct({ img, saveError } = {}) {
  return {
    _id: PRODUCT_ID,
    slug: 'sm-601-pro',
    name: 'SM 601 Pro',
    img,
    save: async function save() {
      state.events.push('db-save');
      if (saveError) throw saveError;
      return this;
    }
  };
}

// --- extractPublicId -------------------------------------------------------

test('extractPublicId: accepts a configured product image URL', () => {
  assert.strictEqual(extractPublicId(IMAGE_URL), PUBLIC_ID);
  assert.strictEqual(extractPublicId(IMAGE_URL, { cloudName: CLOUD_NAME }), PUBLIC_ID);
  assert.strictEqual(PRODUCT_IMAGE_FOLDER, 'sm-brand/products');
});

test('extractPublicId: accepts http, missing version and unknown extension', () => {
  assert.strictEqual(
    extractPublicId(`http://res.cloudinary.com/${CLOUD_NAME}/image/upload/${PUBLIC_ID}`),
    PUBLIC_ID
  );
  assert.strictEqual(
    extractPublicId(`https://res.cloudinary.com/${CLOUD_NAME}/image/upload/${PUBLIC_ID}.webp`),
    PUBLIC_ID
  );
});

test('extractPublicId: rejects external hosts', () => {
  assert.strictEqual(extractPublicId('https://images.example.com/image/upload/v1/sm-brand/products/a.jpg'), null);
  assert.strictEqual(extractPublicId('https://res.cloudinary.com.evil.test/sm-brand-test/image/upload/v1/sm-brand/products/a.jpg'), null);
  assert.strictEqual(extractPublicId('https://notres.cloudinary.com/sm-brand-test/image/upload/v1/sm-brand/products/a.jpg'), null);
  assert.strictEqual(extractPublicId('ftp://res.cloudinary.com/sm-brand-test/image/upload/v1/sm-brand/products/a.jpg'), null);
});

test('extractPublicId: rejects a URL that belongs to another cloud', () => {
  assert.strictEqual(
    extractPublicId(`https://res.cloudinary.com/other-cloud/image/upload/v1/${PUBLIC_ID}.jpg`),
    null
  );
});

test('extractPublicId: rejects unknown folders and nested paths', () => {
  const base = `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v1`;
  assert.strictEqual(extractPublicId(`${base}/sm-brand/other/a.jpg`), null);
  assert.strictEqual(extractPublicId(`${base}/other-folder/products/a.jpg`), null);
  assert.strictEqual(extractPublicId(`${base}/a.jpg`), null);
  assert.strictEqual(extractPublicId(`${base}/sm-brand/products/nested/a.jpg`), null);
  assert.strictEqual(extractPublicId(`${base}/sm-brand/products/a.jpg/extra`), null);
});

test('extractPublicId: rejects malformed and unsafe input', () => {
  assert.strictEqual(extractPublicId(undefined), null);
  assert.strictEqual(extractPublicId(null), null);
  assert.strictEqual(extractPublicId(42), null);
  assert.strictEqual(extractPublicId(''), null);
  assert.strictEqual(extractPublicId('not a url'), null);
  assert.strictEqual(extractPublicId('/assets/img/product.jpg'), null);
  assert.strictEqual(extractPublicId(`${IMAGE_URL}?width=100`), null);
  assert.strictEqual(extractPublicId(`${IMAGE_URL}#frag`), null);
  assert.strictEqual(extractPublicId(`${IMAGE_URL.slice(0, 60)}..%2f..%2fetc.jpg`), null);
  assert.strictEqual(extractPublicId('https://user:pass@res.cloudinary.com/sm-brand-test/image/upload/v1/sm-brand/products/a.jpg'), null);
});

test('extractPublicId: returns null when no cloud name is configured', () => {
  assert.strictEqual(extractPublicId(IMAGE_URL, { cloudName: '' }), null);
  assert.strictEqual(extractPublicId(IMAGE_URL, { cloudName: '   ' }), null);
});

// --- product update -------------------------------------------------------

test('update: unchanged image URL does not delete anything', async () => {
  resetState();
  state.existing = makeProduct({ img: IMAGE_URL });
  const res = createResponse();

  await productController.updateAdminProduct(
    { params: { id: PRODUCT_ID }, body: { img: IMAGE_URL, name: 'SM 601 Pro' } },
    res,
    nextHandler()
  );

  assert.strictEqual(state.nextError, null);
  assert.strictEqual(res.statusCode, 200);
  assert.deepStrictEqual(state.events, ['db-find', 'db-save']);
  assert.strictEqual(state.destroyed.length, 0);
});

test('update: replaces the image and deletes the old asset when nothing references it', async () => {
  resetState();
  state.existing = makeProduct({ img: IMAGE_URL });
  const newUrl = `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v1700000001/sm-brand/products/sm-601-new-1700000001000.jpg`;
  const res = createResponse();

  await productController.updateAdminProduct(
    { params: { id: PRODUCT_ID }, body: { img: newUrl } },
    res,
    nextHandler()
  );

  assert.strictEqual(state.nextError, null);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.data.img, newUrl);
  assert.deepStrictEqual(state.filters, [{ img: IMAGE_URL }]);
  assert.strictEqual(state.destroyed.length, 1);
  assert.strictEqual(state.destroyed[0].publicId, PUBLIC_ID);
  assert.strictEqual(state.destroyed[0].options.resource_type, 'image');
  // Database work must finish before the provider is called.
  assert.deepStrictEqual(state.events, ['db-find', 'db-save', 'count', 'destroy']);
});

test('update: a shared old image is kept', async () => {
  resetState();
  state.existing = makeProduct({ img: IMAGE_URL });
  state.references = 1;
  const res = createResponse();

  await productController.updateAdminProduct(
    { params: { id: PRODUCT_ID }, body: { img: 'https://res.cloudinary.com/sm-brand-test/image/upload/v1/sm-brand/products/other.jpg' } },
    res,
    nextHandler()
  );

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(state.destroyed.length, 0);
  assert.deepStrictEqual(state.events, ['db-find', 'db-save', 'count']);
});

test('update: external and unmanaged old URLs are never deleted', async () => {
  for (const external of [
    'https://images.example.com/photo.jpg',
    '/assets/img/sm-601.webp',
    `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v1/other-folder/photo.jpg`,
    'https://res.cloudinary.com/other-cloud/image/upload/v1/sm-brand/products/photo.jpg',
    'broken-url'
  ]) {
    resetState();
    state.existing = makeProduct({ img: external });
    const res = createResponse();

    await productController.updateAdminProduct(
      { params: { id: PRODUCT_ID }, body: { img: 'https://res.cloudinary.com/sm-brand-test/image/upload/v1/sm-brand/products/new.jpg' } },
      res,
      nextHandler()
    );

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(state.destroyed.length, 0, `must not delete ${external}`);
    assert.deepStrictEqual(state.events, ['db-find', 'db-save']);
  }
});

test('update: a failed database save never reaches Cloudinary', async () => {
  resetState();
  state.existing = makeProduct({ img: IMAGE_URL, saveError: new Error('validation failed') });
  const res = createResponse();

  await productController.updateAdminProduct(
    { params: { id: PRODUCT_ID }, body: { img: 'https://res.cloudinary.com/sm-brand-test/image/upload/v1/sm-brand/products/new.jpg' } },
    res,
    nextHandler()
  );

  assert.ok(state.nextError instanceof Error);
  assert.strictEqual(state.nextError.message, 'validation failed');
  assert.strictEqual(res.body, null);
  assert.strictEqual(state.destroyed.length, 0);
  assert.deepStrictEqual(state.events, ['db-find', 'db-save']);
});

test('update: a failed Cloudinary deletion keeps the successful save', async () => {
  resetState();
  state.existing = makeProduct({ img: IMAGE_URL });
  state.destroyThrows = true;
  const newUrl = `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v1/sm-brand/products/new.jpg`;
  const res = createResponse();

  await productController.updateAdminProduct(
    { params: { id: PRODUCT_ID }, body: { img: newUrl } },
    res,
    nextHandler()
  );

  assert.strictEqual(state.nextError, null);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.success, true);
  assert.strictEqual(res.body.data.img, newUrl);
  assert.strictEqual(state.destroyed.length, 1);
});

test('update: an unexpected destroy result still returns success', async () => {
  resetState();
  state.existing = makeProduct({ img: IMAGE_URL });
  state.destroyResult = 'rate limited';
  const res = createResponse();

  await productController.updateAdminProduct(
    { params: { id: PRODUCT_ID }, body: { img: 'https://res.cloudinary.com/sm-brand-test/image/upload/v1/sm-brand/products/new.jpg' } },
    res,
    nextHandler()
  );

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.success, true);
});

test('update: cleanup is skipped when Cloudinary is not configured', async () => {
  resetState();
  state.existing = makeProduct({ img: IMAGE_URL });
  state.configured = false;
  const res = createResponse();

  await productController.updateAdminProduct(
    { params: { id: PRODUCT_ID }, body: { img: 'https://res.cloudinary.com/sm-brand-test/image/upload/v1/sm-brand/products/new.jpg' } },
    res,
    nextHandler()
  );

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(state.destroyed.length, 0);
});

// --- product delete -------------------------------------------------------

test('delete: removes the record first, then the unused asset', async () => {
  resetState();
  state.deleted = { _id: PRODUCT_ID, img: IMAGE_URL };
  const res = createResponse();

  await productController.deleteAdminProduct({ params: { id: PRODUCT_ID } }, res, nextHandler());

  assert.strictEqual(state.nextError, null);
  assert.strictEqual(res.statusCode, 200);
  assert.deepStrictEqual(res.body.data, { message: 'Product deleted successfully.' });
  assert.deepStrictEqual(state.filters, [{ img: IMAGE_URL }]);
  assert.strictEqual(state.destroyed[0].publicId, PUBLIC_ID);
  assert.deepStrictEqual(state.events, ['db-delete', 'count', 'destroy']);
});

test('delete: keeps an image that another product still uses', async () => {
  resetState();
  state.deleted = { _id: PRODUCT_ID, img: IMAGE_URL };
  state.references = 1;
  const res = createResponse();

  await productController.deleteAdminProduct({ params: { id: PRODUCT_ID } }, res, nextHandler());

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(state.destroyed.length, 0);
  assert.deepStrictEqual(state.events, ['db-delete', 'count']);
});

test('delete: never deletes an external or malformed image', async () => {
  for (const external of ['https://images.example.com/photo.jpg', 'nonsense', '']) {
    resetState();
    state.deleted = { _id: PRODUCT_ID, img: external };
    const res = createResponse();

    await productController.deleteAdminProduct({ params: { id: PRODUCT_ID } }, res, nextHandler());

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(state.destroyed.length, 0);
    assert.deepStrictEqual(state.events, ['db-delete']);
  }
});

test('delete: a failed Cloudinary deletion keeps the successful delete', async () => {
  resetState();
  state.deleted = { _id: PRODUCT_ID, img: IMAGE_URL };
  state.destroyThrows = true;
  const res = createResponse();

  await productController.deleteAdminProduct({ params: { id: PRODUCT_ID } }, res, nextHandler());

  assert.strictEqual(state.nextError, null);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.success, true);
  assert.strictEqual(state.destroyed.length, 1);
});

test('delete: a missing product returns 404 and touches nothing', async () => {
  resetState();
  state.deleted = null;
  const res = createResponse();

  await productController.deleteAdminProduct({ params: { id: PRODUCT_ID } }, res, nextHandler());

  assert.strictEqual(res.statusCode, 404);
  assert.strictEqual(state.destroyed.length, 0);
  assert.deepStrictEqual(state.events, ['db-delete']);
});
