chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'extractContent') {
    const content = extractPageContent();
    sendResponse({ content });
    return true;
  }
});
function extractPageContent() {
  try {
    const main = document.querySelector('main, article, .content, #content, [role="main"]');
    const targetElement = main || document.body;
    if (!targetElement) {
      return document.title || '';
    }
    let text = targetElement.innerText || targetElement.textContent || '';
    text = text.replace(/\s+/g, ' ').trim();
    return text.substring(0, 2000);
  } catch (error) {
    console.error('Error extracting content:', error);
    return document.title || '';
  }
}
function getMetaDescription() {
  const metaDescription = document.querySelector('meta[name="description"]');
  return metaDescription ? metaDescription.content : '';
}
chrome.runtime.sendMessage({ action: 'contentScriptLoaded' });