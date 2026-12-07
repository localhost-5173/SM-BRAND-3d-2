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

const PRODUCT_ID = '507f1f77bcf86cd799439011';

const state = {
  productCreatePayload: null,
  productFindByIdResult: null,
  productSaves: 0,
  spareCreatePayload: null,
  spareUpdateArgs: null,
  settingsUpdateArg: null,
  nextError: null
};

stubModule('../src/models/Product', {
  create: async (payload) => {
    state.productCreatePayload = payload;
    return { _id: 'created-product', ...payload };
  },
  findById: async () => state.productFindByIdResult
});

stubModule('../src/models/Spare', {
  create: async (payload) => {
    state.spareCreatePayload = payload;
    return { _id: 'created-spare', ...payload };
  },
  findByIdAndUpdate: async (...args) => {
    state.spareUpdateArgs = args;
    return { _id: 'updated-spare', ...args[1].$set };
  }
});

stubModule('../src/models/Settings', {
  getSingleton: async () => ({}),
  findOneAndUpdate: async (...args) => {
    state.settingsUpdateArg = args[1];
    return { _id: 'settings-1', ...args[1].$set };
  }
});

const productController = require('../src/controllers/productController');
const spareController = require('../src/controllers/spareController');
const settingsController = require('../src/controllers/settingsController');

function nextHandler() {
  return (err) => {
    state.nextError = err;
  };
}

test('F-11: product creation binds only whitelisted fields', async () => {
  state.nextError = null;
  const res = createResponse();

  await productController.createAdminProduct(
    {
      body: {
        name: 'Semi-Automatic Strapper',
        slug: 'semi-auto-strapper',
        category: 'machines',
        tag: 'semi',
        _id: 'attacker-supplied-id',
        __v: 42,
        role: 'admin',
        token_version: 7,
        createdAt: '2020-01-01T00:00:00.000Z',
        unexpected_field: 'should be dropped'
      }
    },
    res,
    nextHandler()
  );

  assert.strictEqual(state.nextError, null);
  assert.strictEqual(res.statusCode, 201);

  const payload = state.productCreatePayload;
  assert.strictEqual(payload.name, 'Semi-Automatic Strapper');
  assert.strictEqual(payload.slug, 'semi-auto-strapper');
  assert.strictEqual(payload.category, 'machines');
  assert.strictEqual(payload.tag, 'semi');

  for (const protectedField of ['_id', '__v', 'role', 'token_version', 'createdAt', 'unexpected_field']) {
    assert.strictEqual(protectedField in payload, false, `${protectedField} must not be bound`);
  }
});

test('F-11: product specs are bounded to a sane shape', async () => {
  state.nextError = null;
  const res = createResponse();

  await productController.createAdminProduct(
    {
      body: {
        name: 'X',
        specs: Array.from({ length: 100 }, (_, index) => [`Label ${index}`, 'v'.repeat(500)])
      }
    },
    res,
    nextHandler()
  );

  assert.strictEqual(state.productCreatePayload.specs.length, 40);
  assert.strictEqual(state.productCreatePayload.specs[0][1].length, 160);
});

test('F-11: product update cannot overwrite identifiers or internal fields', async () => {
  state.nextError = null;
  state.productSaves = 0;

  const existing = {
    _id: PRODUCT_ID,
    slug: 'old-slug',
    name: 'Old name',
    save: async function save() {
      state.productSaves += 1;
      return this;
    }
  };
  state.productFindByIdResult = existing;

  const res = createResponse();
  await productController.updateAdminProduct(
    {
      params: { id: PRODUCT_ID },
      body: {
        name: 'New name',
        _id: 'attacker-supplied-id',
        role: 'admin',
        token_version: 99
      }
    },
    res,
    nextHandler()
  );

  assert.strictEqual(state.nextError, null);
  assert.strictEqual(state.productSaves, 1);
  assert.strictEqual(existing.name, 'New name');
  assert.strictEqual(existing._id, PRODUCT_ID);
  assert.strictEqual(existing.role, undefined);
  assert.strictEqual(existing.token_version, undefined);
});

test('F-11: product slug immutability is preserved', async () => {
  state.nextError = null;
  state.productSaves = 0;
  state.productFindByIdResult = {
    _id: PRODUCT_ID,
    slug: 'old-slug',
    save: async function save() {
      state.productSaves += 1;
      return this;
    }
  };

  const res = createResponse();
  await productController.updateAdminProduct(
    { params: { id: PRODUCT_ID }, body: { slug: 'new-slug' } },
    res,
    nextHandler()
  );

  assert.strictEqual(res.statusCode, 422);
  assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  assert.strictEqual(state.productSaves, 0);
});

test('F-11: spare creation and update bind only whitelisted fields', async () => {
  state.nextError = null;

  const createRes = createResponse();
  await spareController.createAdminSpare(
    { body: { name: 'Blade', _id: 'attacker', createdAt: 'x', token_version: 3 } },
    createRes,
    nextHandler()
  );

  assert.strictEqual(state.nextError, null);
  assert.deepStrictEqual(Object.keys(state.spareCreatePayload).sort(), ['name']);

  const updateRes = createResponse();
  await spareController.updateAdminSpare(
    {
      params: { id: PRODUCT_ID },
      body: { name: 'Blade v2', _id: 'attacker', createdAt: 'x', internal_flag: true }
    },
    updateRes,
    nextHandler()
  );

  assert.strictEqual(state.nextError, null);
  assert.deepStrictEqual(state.spareUpdateArgs[1], { $set: { name: 'Blade v2' } });
  assert.strictEqual(state.spareUpdateArgs[2].runValidators, true);
});

test('F-11: settings depot rows are whitelisted, bounded and capped', async () => {
  state.nextError = null;
  const res = createResponse();

  const depots = Array.from({ length: 30 }, (_, index) => ({
    city: `City ${index}`,
    hub_name: 'Hub',
    address: 'a'.repeat(500),
    hub_type: 'Depot',
    hours: '9-5',
    note: 'n',
    _id: 'attacker-supplied-depot-id',
    private_field: 'must be dropped'
  }));

  await settingsController.updateAdminSettings(
    {
      body: {
        singleton_key: 'hijacked',
        email: 'ops@example.com',
        depots
      }
    },
    res,
    nextHandler()
  );

  assert.strictEqual(state.nextError, null);

  const update = state.settingsUpdateArg.$set;
  assert.strictEqual('singleton_key' in update, false);
  assert.strictEqual(update.depots.length, 20);

  const firstDepot = update.depots[0];
  assert.strictEqual(firstDepot.address.length, 240);
  assert.strictEqual('_id' in firstDepot, false);
  assert.strictEqual('private_field' in firstDepot, false);
  assert.deepStrictEqual(Object.keys(firstDepot).sort(), [
    'address',
    'city',
    'hours',
    'hub_name',
    'hub_type',
    'note'
  ]);
});

test('F-11: non-array depot payloads are rejected instead of silently ignored', async () => {
  state.nextError = null;
  state.settingsUpdateArg = null;
  const res = createResponse();

  await settingsController.updateAdminSettings(
    { body: { depots: 'not-an-array' } },
    res,
    nextHandler()
  );

  assert.strictEqual(res.statusCode, 422);
  assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  assert.strictEqual(state.settingsUpdateArg, null);
});
