// A private instance can ask for a password at its gateway before GitLab's own
// pages under /users (sign-in, sign-up, OAuth): unfurl_cloud_template's
// sign_in_password. OC_SIGN_IN_PASSWORD answers it; unset, nothing changes.

const USER = process.env.OC_SIGN_IN_USER || 'staging'
const PASSWORD = process.env.OC_SIGN_IN_PASSWORD

const authorization = PASSWORD && `Basic ${Buffer.from(`${USER}:${PASSWORD}`).toString('base64')}`

function isGated(url) {
  const server = process.env.UNFURL_CLOUD_SERVER || process.env.OC_URL
  if(!authorization || !server) return false
  const {host, pathname} = new URL(url, server)
  // never to another host, nor to git and the API, which have their own Authorization
  return host == new URL(server).host && /^\/users([/.]|$)/.test(pathname)
}

// in redirects too: / sends you to /users/sign_in, and signing in sends you back to /
function addSignInPassword(axios) {
  axios.interceptors.request.use(config => {
    if(isGated(config.url)) config.headers.Authorization = authorization
    const next = config.beforeRedirect
    config.beforeRedirect = (options, ...rest) => {
      if(authorization) {
        for(const header of Object.keys(options.headers)) {
          if(header.toLowerCase() == 'authorization' && options.headers[header] == authorization) delete options.headers[header]
        }
        if(isGated(options.href)) options.headers.Authorization = authorization
      }
      next?.(options, ...rest)
    }
    return config
  })
  return axios
}

module.exports = {addSignInPassword, isGated}
