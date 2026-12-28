/**
 * ==========================================
 * LINKS OF A PROJECT (SQL 028)
 * ==========================================
 *
 * getMyTaskProjectLinks(projectId)            { links: [{ id, name, url, canEdit }], canAdd, installed }
 * saveMyTaskProjectLink(change)               { projectId, name, url } · { id, name, url } · { id, remove: true }
 * myTaskProjectLinks_(list)                   checks the links typed in the new-project form
 * myTaskApplyProjectLinks_(result, links, user)  for createMyTaskProject: never fails the create
 *
 * Only web addresses (http, https). A link without a name shows its web site.
 */

const MYTASK_LINKS_MAX = 30;

// 'figma.com/x' → 'https://figma.com/x'; anything that is not a web address → ''
function myTaskLinkUrl_(value) {
  let url = String(value == null ? '' : value).trim();
  if (url && !/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;
  // No name or password inside the address (https://user:secret@site)
  return url.length <= 2000 && /^https?:\/\/[^\s\/?#@\\]+\.[^\s\/?#@\\]+([\/?#][^\s\\]*)?$/i.test(url) ? url : '';
}

function myTaskLink_(item) {
  item = item || {};
  const url = myTaskLinkUrl_(item.url);
  if (!url) return null;
  const name = String(item.name == null ? '' : item.name).trim() || url.replace(/^https?:\/\/(www\.)?/i, '').split(/[\/?#]/)[0];
  return { name: name.slice(0, 100), url: url };
}

function myTaskProjectLinks_(list) {
  const links = (Array.isArray(list) ? list : []).map(myTaskLink_);
  if (links.length > MYTASK_LINKS_MAX || links.includes(null)) throw new Error('INVALID_LINKS');
  return links;
}

function myTaskLinkRpc_(change, user) {
  try {
    return myTaskSupabaseRpc_('mytask_save_project_link_v1', {
      p_change: change, p_actor: { staffId: user.staffId, email: user.email, role: user.role }
    });
  } catch (error) {
    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) return { success: false, error: 'LINKS_NOT_INSTALLED' };
    throw error;
  }
}

// Whoever may open the project may see its links
function getMyTaskProjectLinks(projectId) {

  const user = requireMyTaskUser_();
  const id = String(projectId || '').trim();
  if (!id || id.length > 200) throw new Error('INVALID_PROJECT_ID');

  const reads = myTaskSupabaseParallel_([
    { table: 'TD_Project', query: { select: 'ID_Project,Person_In_Charge,Related_Person_In_Charge,ID_Status', ID_Project: 'eq.' + id, limit: 2 } },
    { table: 'TD_ProjectLink', query: { select: 'ID_Link,Link_Name,Link_Url,Created_By', ID_Project: 'eq.' + id, order: 'Created_Date.asc,Sort_Order.asc', limit: 100 } }
  ]);
  const project = myTaskParallelValue_(reads[0])[0];
  if (!project || !myTaskCanViewProject_(user, project)) throw new Error('ACCESS_DENIED_OR_PROJECT_NOT_FOUND');
  if (!reads[1].ok) {
    console.warn('Project links not read');
    return { success: true, projectId: id, links: [], canAdd: false, installed: false };
  }

  const open = project.ID_Status !== MYTASK_CONFIG.STATUS.CANCEL;
  const leads = open && (myTaskCanAccessAll_(user) || myTaskMatchesPerson_(project.Person_In_Charge, user));

  return {
    success: true,
    projectId: id,
    installed: true,
    links: reads[1].value.map(function(row) {
      return {
        id: row.ID_Link, name: row.Link_Name, url: myTaskLinkUrl_(row.Link_Url),
        canEdit: Boolean(leads || (open && user.staffId && row.Created_By === user.staffId))
      };
    }).filter(function(link) { return link.url; }),
    canAdd: Boolean(leads || (open && myTaskMatchesPerson_(project.Related_Person_In_Charge, user)))
  };

}

function saveMyTaskProjectLink(change) {

  const user = requireMyTaskUser_();
  change = change || {};
  const id = String(change.id || '').trim();
  const projectId = String(change.projectId || '').trim();
  if ((!id && !projectId) || id.length > 200 || projectId.length > 200) throw new Error('INVALID_LINK');

  if (id && change.remove === true) return myTaskLinkRpc_({ id: id, remove: true }, user);

  const link = myTaskLink_(change);
  if (!link) return { success: false, error: 'INVALID_LINK_URL' };

  return myTaskLinkRpc_(id ? { id: id, name: link.name, url: link.url } : { projectId: projectId, links: [link] }, user);

}

// The project is saved already: a problem here is reported (linksSaved: false), not thrown
function myTaskApplyProjectLinks_(result, links, user) {
  if (!links.length || !result.projectId || result.success !== true) return result;
  result.linksSaved = false;
  try {
    const answer = myTaskLinkRpc_({ projectId: result.projectId, links: links, created: true }, user);
    result.linksSaved = Boolean(answer && answer.success === true);
  } catch (error) {
    console.warn('Project links not saved: ' + error.message);
  }
  return result;
}
