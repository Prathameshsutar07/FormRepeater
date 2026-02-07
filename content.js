console.log('Form Autofill content script loaded');

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'detectFields') {
    const fields = detectFormFields();
    sendResponse({ fields });
  }
  return true;
});

function detectFormFields() {
  const fields = [];
  const inputs = document.querySelectorAll('input, textarea, select');
  
  inputs.forEach((input, index) => {
    if (input.type === 'submit' || input.type === 'button' || input.type === 'hidden') {
      return;
    }
    
    fields.push({
      name: input.name || input.id || `field_${index}`,
      type: input.type || input.tagName.toLowerCase(),
      label: getLabel(input),
      required: input.required
    });
  });
  
  return fields;
}

function getLabel(input) {
  if (input.labels && input.labels.length > 0) {
    return input.labels[0].textContent.trim();
  }
  return input.placeholder || input.name || input.id;
}