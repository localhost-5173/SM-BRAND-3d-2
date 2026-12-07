const test = require('node:test');
const assert = require('node:assert');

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

function stubModule(relativePath, exports) {
  const filename = require.resolve(relativePath);
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

const captured = { productFilter: null, leadFilter: null, nextError: null };

stubModule('../src/models/Product', {
  find(filter) {
    captured.productFilter = filter;
    return {
      sort() {
        return this;
      },
      lean() {
        return Promise.resolve([]);
      }
    };
  }
});

stubModule('../src/models/Lead', {
  find(filter) {
    captured.leadFilter = filter;
    return {
      sort() {
        return this;
      },
      skip() {
        return this;
      },
      limit() {
        return this;
      },
      lean() {
        return Promise.resolve([]);
      }
    };
  },
  countDocuments() {
    return Promise.resolve(0);
  }
});

const productController = require('../src/controllers/productController');
const leadController = require('../src/controllers/leadController');

test('F-12: product admin search escapes metacharacters before reaching MongoDB', async () => {
  const res = createResponse();
  await productController.getAdminProducts(
    { query: { search: '(a+)+$' } },
    res,
    (err) => {
      captured.nextError = err;
    }
  );

  assert.strictEqual(captured.nextError, null);
  assert.strictEqual(captured.productFilter.$or[0].name.$regex, '\\(a\\+\\)\\+\\$');
  assert.strictEqual(captured.productFilter.$or[1].slug.$options, 'i');
});

test('F-12: product admin search is capped at the maximum length', async () => {
  const res = createResponse();
  await productController.getAdminProducts(
    { query: { search: 'x'.repeat(300) } },
    res,
    (err) => {
      captured.nextError = err;
    }
  );

  assert.strictEqual(captured.nextError, null);
  assert.strictEqual(captured.productFilter.$or[0].name.$regex.length, 64);
});

test('F-12: a whitespace-only product search adds no regex filter', async () => {
  const res = createResponse();
  await productController.getAdminProducts(
    { query: { search: '   ' } },
    res,
    (err) => {
      captured.nextError = err;
    }
  );

  assert.strictEqual(captured.nextError, null);
  assert.strictEqual(captured.productFilter.$or, undefined);
});

test('F-12: lead admin search escapes metacharacters before reaching MongoDB', async () => {
  const res = createResponse();
  await leadController.getAdminLeads(
    { query: { search: '.*' } },
    res,
    (err) => {
      captured.nextError = err;
    }
  );

  assert.strictEqual(captured.nextError, null);
  assert.strictEqual(captured.leadFilter.$or[0].name.$regex, '\\.\\*');
  assert.strictEqual(captured.leadFilter.$or[2].city.$options, 'i');
});
