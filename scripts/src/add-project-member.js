#!/usr/bin/env node

const {extractCsrf} = require("./shared/util.js")
const axios = require('./shared/axios-instance.js')
const FormData = require('form-data')
const login = require('./shared/login.js')

async function addProjectMember(o) {
  const {username, project, accessLevel} = o
  // as the given user, e.g. the project's owner, rather than the admin;
  // impersonating takes the admin
  const asUser = o['login-username']
  if(!(await login(undefined, asUser, o['login-password'], asUser? false: undefined))) {
    throw new Error(`Could not log in as ${asUser || process.env.OC_USERNAME}`)
  }


  const matchingUsers = (await axios.get(`${process.env.UNFURL_CLOUD_SERVER || process.env.OC_URL}/-/autocomplete/users.json?search=${username}`)).data

  const user_id = `${matchingUsers.find(u => u.username == username).id}` // ffs gitlab

  const url = `${process.env.UNFURL_CLOUD_SERVER || process.env.OC_URL}/${project}/-/project_members`
  // a dashboard made by signing up is imported in a worker after create-user
  // returns, and until then its pages are not found
  let membersPage
  for(let attempt = 0; attempt < 30; attempt++) {
    membersPage = await axios.get(url)
    if(membersPage.status < 400) break
    await new Promise(resolve => setTimeout(resolve, 2000))
  }
  if(membersPage.status >= 400) throw new Error(`${url} answered ${membersPage.status}`)
  const page = membersPage.data
  const authenticity_token = extractCsrf(page)


  const invitationUrl = `${process.env.UNFURL_CLOUD_SERVER || process.env.OC_URL}/api/v4/projects/${encodeURIComponent(project)}/invitations`
  const body = {
      user_id,
      format: 'json',
      invite_source: 'project-members-page',
      tasks_project_id: '',
      tasks_to_be_done: [],
      access_level: accessLevel || 30
  }

  const response = await axios.post(
    invitationUrl, body,
    {
      headers: {
        'X-CSRF-Token': authenticity_token
      }
    }
  )

  const status = response.status

  if(status < 400 && status >= 200) { return true }
  else {
    // console.error(response)
    throw new Error(`Could not add ${username} to ${project}`)
  }
}

async function main() {
  const args = require('minimist')(process.argv.slice(2))
  await addProjectMember({
    accesslevel: args['access-level'] || 30,
    project: args['project-path'] || args['project'],
    ...args
  })
}

async function tryMain() {
  try {
    await main()
  } catch(e) {
    console.error(e.message)
    process.exit(1)
  }
}

if(require.main == module) {
  tryMain()
}

module.exports = addProjectMember
