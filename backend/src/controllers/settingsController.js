const Settings = require('../models/Settings');
const { normalizeWhatsApp, isValidWhatsApp } = require('../utils/phoneNormalizer');
const { pickAllowedFields, toBoundedString } = require('../utils/fieldWhitelist');

// F-11: depot rows are nested free text rendered on the public site, so each field is
// explicitly whitelisted, coerced to a trimmed string and capped to its model limit.
const DEPOT_WRITABLE_FIELDS = ['city', 'hub_name', 'address', 'hub_type', 'hours', 'note'];
const DEPOT_FIELD_MAX_LENGTHS = {
  city: 60,
  hub_name: 80,
  address: 240,
  hub_type: 80,
  hours: 80,
  note: 240
};
const MAX_DEPOTS = 20;

function normalizeDepots(depots) {
  if (!Array.isArray(depots)) {
    return null;
  }

  return depots.slice(0, MAX_DEPOTS).map((depot) => {
    const picked = pickAllowedFields(depot, DEPOT_WRITABLE_FIELDS);
    for (const field of Object.keys(picked)) {
      picked[field] = toBoundedString(picked[field], DEPOT_FIELD_MAX_LENGTHS[field]);
    }
    return picked;
  });
}

/**
 * Public: Get global contact coordinates, phone numbers, and depot locations.
 */
async function getPublicSettings(req, res, next) {
  try {
    const settings = await Settings.getSingleton();
    return res.json({
      success: true,
      data: settings
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Get full editable settings document.
 */
async function getAdminSettings(req, res, next) {
  try {
    const settings = await Settings.getSingleton();
    return res.json({
      success: true,
      data: settings
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Update global contact coordinates, phone numbers, and depot addresses.
 */
async function updateAdminSettings(req, res, next) {
  try {
    const { whatsapp_number, phone_display, email, operating_hours, emergency_hours, response_time_note, depots } = req.body;
    const update = {};

    if (whatsapp_number !== undefined) {
      if (!isValidWhatsApp(whatsapp_number)) {
        return res.status(422).json({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'WhatsApp number must contain between 10 and 15 digits after normalization.'
          }
        });
      }
      update.whatsapp_number = normalizeWhatsApp(whatsapp_number);
    }

    if (phone_display !== undefined) update.phone_display = String(phone_display).trim();
    if (email !== undefined) update.email = String(email).trim().toLowerCase();
    if (operating_hours !== undefined) update.operating_hours = String(operating_hours).trim();
    if (emergency_hours !== undefined) update.emergency_hours = String(emergency_hours).trim();
    if (response_time_note !== undefined) update.response_time_note = String(response_time_note).trim();

    if (depots !== undefined) {
      const normalizedDepots = normalizeDepots(depots);
      if (!normalizedDepots) {
        return res.status(422).json({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Depots must be provided as an array of depot objects.'
          }
        });
      }
      update.depots = normalizedDepots;
    }

    const updated = await Settings.findOneAndUpdate(
      { singleton_key: 'main' },
      { $set: update },
      { new: true, runValidators: true, upsert: true }
    );

    return res.json({
      success: true,
      data: updated
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getPublicSettings,
  getAdminSettings,
  updateAdminSettings
};
