import mongoose from '../lib/db.js';
import Tenant from '../models/Tenant.js';
import TenantSettings from '../models/TenantSettings.js';
import User from '../models/User.js';
import Event from '../models/Event.js';
import MediaAsset from '../models/MediaAsset.js';
import Category from '../models/Category.js';
import Audience from '../models/Audience.js';
import EventCharacter from '../models/EventCharacter.js';
import ApiToken from '../models/ApiToken.js';
import ShareLink from '../models/ShareLink.js';
import Notification from '../models/Notification.js';
import { TENANT_STATUS } from '../config/constants.js';

function refused() {
  const error = new Error('Only an empty, suspended calendar with a matching slug may be deleted.');
  error.code = 'TENANT_DELETE_REFUSED';
  error.status = 400;
  return error;
}

// The platform route enforces super-admin permission. Never cascade-delete tenant
// content: any reference blocks deletion, including inactive memberships. Settings
// and the empty tenant are removed atomically; audit history is intentionally kept.
export async function deleteEmptySuspendedTenant(id, confirmSlug) {
  if (!mongoose.Types.ObjectId.isValid(String(id)) || typeof confirmSlug !== 'string' || !confirmSlug) throw refused();
  return mongoose.connection.transaction(async (session) => {
    const tenant = await Tenant.findOne({ _id: id, slug: confirmSlug, status: TENANT_STATUS.SUSPENDED }).session(session);
    if (!tenant) throw refused();
    const references = [
      [User, { 'tenantMemberships.tenantId': tenant._id }],
      ...[Event, MediaAsset, Category, Audience, EventCharacter, ApiToken, ShareLink, Notification]
        .map((Model) => [Model, { tenantId: tenant._id }]),
    ];
    // MongoDB transactions do not support parallel operations on one session.
    for (const [Model, query] of references) {
      if (await Model.exists(query).session(session)) throw refused();
    }
    await TenantSettings.deleteOne({ tenantId: tenant._id }, { session });
    const result = await Tenant.deleteOne({ _id: tenant._id, slug: confirmSlug, status: TENANT_STATUS.SUSPENDED }, { session });
    if (result.deletedCount !== 1) throw refused();
    return { _id: tenant._id, name: tenant.name, slug: tenant.slug };
  });
}
