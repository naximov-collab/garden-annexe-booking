// Sends every other address (www., .com, .uk) to the main site with a permanent redirect, keeping the path.
const MAIN = "https://caterhamannexe.co.uk";

export default {
  fetch(request) {
    const url = new URL(request.url);
    return Response.redirect(MAIN + url.pathname + url.search, 301);
  },
};
