let detectedFields = [];
let submitButtons = [];
let selectedSubmitButton = null;
let excelData = [];
let excelHeaders = [];
let fieldMapping = {};
let currentStep = 1;
let isProcessing = false;
let currentIndex = 0;
let savedTemplates = [];

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  document.getElementById('formUrl').value = tab.url;
  
  // Load saved templates
  await loadTemplates();
  
  // Event listeners
  document.getElementById('detectBtn').addEventListener('click', detectFields);
  document.getElementById('excelFile').addEventListener('change', handleFileUpload);
  document.getElementById('startBtn').addEventListener('click', startAutofill);
  document.getElementById('stopBtn').addEventListener('click', stopProcessing);
  document.getElementById('resetBtn').addEventListener('click', resetExtension);
  document.getElementById('saveTemplateBtn').addEventListener('click', saveTemplate);
});

// Load saved templates from storage
async function loadTemplates() {
  const result = await chrome.storage.local.get(['templates']);
  savedTemplates = result.templates || [];
  renderTemplates();
}

// Render templates list
function renderTemplates() {
  const templateList = document.getElementById('templateList');
  const noTemplates = document.getElementById('noTemplates');
  
  if (savedTemplates.length === 0) {
    templateList.innerHTML = '';
    noTemplates.classList.remove('hidden');
    return;
  }
  
  noTemplates.classList.add('hidden');
  templateList.innerHTML = '';
  
  savedTemplates.forEach((template, index) => {
    const item = document.createElement('div');
    item.className = 'template-item';
    
    const info = document.createElement('div');
    info.className = 'template-info';
    info.innerHTML = `
      <div class="template-name">${template.name}</div>
      <div class="template-url">${new URL(template.url).hostname}</div>
    `;
    
    const actions = document.createElement('div');
    actions.className = 'template-actions';
    
    const loadBtn = document.createElement('button');
    loadBtn.className = 'btn-icon load';
    loadBtn.textContent = 'Load';
    loadBtn.onclick = () => loadTemplate(index);
    
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn-icon delete';
    deleteBtn.textContent = 'Delete';
    deleteBtn.onclick = () => deleteTemplate(index);
    
    actions.appendChild(loadBtn);
    actions.appendChild(deleteBtn);
    
    item.appendChild(info);
    item.appendChild(actions);
    templateList.appendChild(item);
  });
}

// Load a saved template
async function loadTemplate(index) {
  const template = savedTemplates[index];
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  
  // Check if current URL matches template URL
  const currentHost = new URL(tab.url).hostname;
  const templateHost = new URL(template.url).hostname;
  
  if (currentHost !== templateHost) {
    showAlert('Template is for a different website. Please navigate to: ' + template.url, 'error');
    return;
  }
  
  // Load template data
  detectedFields = template.fields;
  submitButtons = template.submitButtons;
  selectedSubmitButton = template.selectedSubmitButton;
  fieldMapping = template.mapping;
  
  showAlert('Template loaded successfully', 'success');
  goToStep(2);
  
  // Show upload file section directly
  document.getElementById('fieldMappingContainer').classList.add('hidden');
}

// Delete a template
async function deleteTemplate(index) {
  if (!confirm('Are you sure you want to delete this template?')) {
    return;
  }
  
  savedTemplates.splice(index, 1);
  await chrome.storage.local.set({ templates: savedTemplates });
  renderTemplates();
  showAlert('Template deleted successfully', 'success');
}

// Save current mapping as template
async function saveTemplate() {
  if (detectedFields.length === 0) {
    showAlert('Please detect form fields first', 'error');
    return;
  }
  
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const templateName = document.getElementById('templateName').value.trim() || 
                       `Template ${savedTemplates.length + 1}`;
  
  const template = {
    name: templateName,
    url: tab.url,
    fields: detectedFields,
    submitButtons: submitButtons,
    selectedSubmitButton: selectedSubmitButton,
    mapping: fieldMapping,
    createdAt: new Date().toISOString()
  };
  
  // Check if template already exists for this URL
  const existingIndex = savedTemplates.findIndex(t => t.url === tab.url && t.name === templateName);
  
  if (existingIndex !== -1) {
    if (!confirm('A template with this name already exists for this URL. Overwrite?')) {
      return;
    }
    savedTemplates[existingIndex] = template;
  } else {
    savedTemplates.push(template);
  }
  
  await chrome.storage.local.set({ templates: savedTemplates });
  renderTemplates();
  
  document.getElementById('templateName').value = '';
  showAlert('Template saved successfully', 'success');
}

// Detect form fields and submit buttons
async function detectFields() {
  showAlert('Detecting form fields...', 'info');
  
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      function: extractFormData
    });
    
    if (results && results[0] && results[0].result) {
      const { fields, buttons } = results[0].result;
      detectedFields = fields;
      submitButtons = buttons;
      
      if (detectedFields.length === 0) {
        showAlert('No form fields detected on this page', 'error');
        return;
      }
      
      if (submitButtons.length === 0) {
        showAlert('Warning: No submit buttons detected', 'error');
      }
      
      showAlert(`Detected ${detectedFields.length} fields and ${submitButtons.length} submit buttons`, 'success');
      goToStep(2);
    } else {
      showAlert('Failed to detect fields', 'error');
    }
  } catch (error) {
    showAlert('Error: ' + error.message, 'error');
  }
}

// Function to inject into page to extract form data
function extractFormData() {
  const fields = [];
  const buttons = [];
  
  // Extract form fields
  const inputs = document.querySelectorAll('input, textarea, select');
  inputs.forEach((input, index) => {
    if (input.type === 'submit' || input.type === 'button' || input.type === 'hidden') {
      return;
    }
    
    const name = input.name || input.id || `field_${index}`;
    const type = input.type || input.tagName.toLowerCase();
    const label = getFieldLabel(input);
    const required = input.required || input.hasAttribute('required');
    
    fields.push({
      name,
      type,
      label: label || name,
      required,
      selector: getUniqueSelector(input)
    });
  });
  
  // Extract submit buttons
  const submitInputs = document.querySelectorAll('input[type="submit"], button[type="submit"]');
  const buttonElements = document.querySelectorAll('button');
  
  submitInputs.forEach((btn, index) => {
    buttons.push({
      text: btn.value || btn.textContent.trim() || `Submit ${index + 1}`,
      selector: getUniqueSelector(btn),
      type: 'submit'
    });
  });
  
  buttonElements.forEach((btn, index) => {
    const text = btn.textContent.trim().toLowerCase();
    if (!btn.type || btn.type !== 'submit') {
      if (text.includes('submit') || text.includes('save') || text.includes('send') || 
          text.includes('continue') || text.includes('next')) {
        buttons.push({
          text: btn.textContent.trim() || `Button ${index + 1}`,
          selector: getUniqueSelector(btn),
          type: 'button'
        });
      }
    }
  });
  
  function getFieldLabel(input) {
    if (input.labels && input.labels.length > 0) {
      return input.labels[0].textContent.trim();
    }
    const label = document.querySelector(`label[for="${input.id}"]`);
    if (label) {
      return label.textContent.trim();
    }
    return input.placeholder || null;
  }
  
  function getUniqueSelector(element) {
    if (element.id) {
      return `#${element.id}`;
    }
    if (element.name) {
      return `[name="${element.name}"]`;
    }
    if (element.className) {
      const classes = element.className.split(' ').filter(c => c).join('.');
      if (classes) {
        return `${element.tagName.toLowerCase()}.${classes}`;
      }
    }
    return null;
  }
  
  return { fields, buttons };
}

// Handle Excel file upload
function handleFileUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  
  showAlert('Reading Excel file...', 'info');
  
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const jsonData = XLSX.utils.sheet_to_json(firstSheet);
      
      if (jsonData.length === 0) {
        showAlert('Excel file is empty', 'error');
        return;
      }
      
      excelData = jsonData;
      excelHeaders = Object.keys(jsonData[0]);
      
      showAlert(`Loaded ${excelData.length} rows from Excel`, 'success');
      renderFieldMapping();
      renderSubmitButtons();
      document.getElementById('fieldMappingContainer').classList.remove('hidden');
    } catch (error) {
      showAlert('Error reading Excel: ' + error.message, 'error');
    }
  };
  reader.readAsArrayBuffer(file);
}

// Render submit buttons selection
function renderSubmitButtons() {
  const submitBtnList = document.getElementById('submitBtnList');
  submitBtnList.innerHTML = '';
  
  if (submitButtons.length === 0) {
    submitBtnList.innerHTML = '<div style="color: #9ca3af; font-size: 12px;">No submit buttons detected</div>';
    return;
  }
  
  submitButtons.forEach((button, index) => {
    const btnItem = document.createElement('div');
    btnItem.className = 'submit-btn-item';
    btnItem.textContent = button.text;
    
    if (selectedSubmitButton === index || (selectedSubmitButton === null && index === 0)) {
      btnItem.classList.add('selected');
      selectedSubmitButton = index;
    }
    
    btnItem.onclick = () => {
      document.querySelectorAll('.submit-btn-item').forEach(el => el.classList.remove('selected'));
      btnItem.classList.add('selected');
      selectedSubmitButton = index;
    };
    
    submitBtnList.appendChild(btnItem);
  });
}

// Render field mapping UI
function renderFieldMapping() {
  const fieldList = document.getElementById('fieldList');
  fieldList.innerHTML = '';
  
  // Auto-map fields if not already mapped
  if (Object.keys(fieldMapping).length === 0) {
    detectedFields.forEach(field => {
      const matchingHeader = excelHeaders.find(h => 
        h.toLowerCase().replace(/[^a-z]/g, '') === 
        field.name.toLowerCase().replace(/[^a-z]/g, '')
      );
      if (matchingHeader) {
        fieldMapping[field.name] = matchingHeader;
      }
    });
  }
  
  detectedFields.forEach(field => {
    const fieldItem = document.createElement('div');
    fieldItem.className = 'field-item';
    
    const fieldInfo = document.createElement('div');
    fieldInfo.className = 'field-info';
    
    const fieldMeta = document.createElement('div');
    fieldMeta.className = 'field-meta';
    fieldMeta.innerHTML = `
      <span class="field-type">${field.type}</span>
      ${field.required ? '<span class="field-required">Required</span>' : ''}
    `;
    
    fieldInfo.innerHTML = `<div class="field-name">${field.label}</div>`;
    fieldInfo.appendChild(fieldMeta);
    
    const fieldMappingDiv = document.createElement('div');
    fieldMappingDiv.className = 'field-mapping';
    
    const select = document.createElement('select');
    select.innerHTML = '<option value="">-- Select Column --</option>';
    excelHeaders.forEach(header => {
      const option = document.createElement('option');
      option.value = header;
      option.textContent = header;
      if (fieldMapping[field.name] === header) {
        option.selected = true;
      }
      select.appendChild(option);
    });
    
    select.addEventListener('change', (e) => {
      fieldMapping[field.name] = e.target.value;
    });
    
    fieldMappingDiv.appendChild(select);
    fieldItem.appendChild(fieldInfo);
    fieldItem.appendChild(fieldMappingDiv);
    fieldList.appendChild(fieldItem);
  });
}

// Start autofill process
async function startAutofill() {
  if (excelData.length === 0) {
    showAlert('Please upload Excel file first', 'error');
    return;
  }
  
  if (selectedSubmitButton === null && submitButtons.length > 0) {
    showAlert('Please select a submit button', 'error');
    return;
  }
  
  const recursiveMode = document.getElementById('recursiveMode').checked;
  
  goToStep(3);
  isProcessing = true;
  currentIndex = 0;
  
  await processRow(recursiveMode);
}

// Process a single row
async function processRow(recursiveMode) {
  if (!isProcessing || currentIndex >= excelData.length) {
    isProcessing = false;
    showAlert(`Completed ${currentIndex} submissions`, 'success');
    updateProgress(100);
    return;
  }
  
  const row = excelData[currentIndex];
  const formData = {};
  
  detectedFields.forEach(field => {
    const excelColumn = fieldMapping[field.name];
    if (excelColumn && row[excelColumn]) {
      formData[field.selector] = row[excelColumn];
    }
  });
  
  showAlert(`Processing row ${currentIndex + 1} of ${excelData.length}...`, 'info');
  updateProgress((currentIndex + 1) / excelData.length * 100);
  
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const formUrl = document.getElementById('formUrl').value;
    
    // Reload the form URL if not on the page (for recursive submissions after first)
    if (currentIndex > 0 && recursiveMode) {
      await chrome.tabs.update(tab.id, { url: formUrl });
      // Wait for page to load
      await waitForPageLoad(tab.id);
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
    
    // Fill form fields
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      function: fillFormFields,
      args: [formData]
    });
    
    // Wait for form fill
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    // Click submit button if recursive mode
    if (recursiveMode && selectedSubmitButton !== null) {
      const submitSelector = submitButtons[selectedSubmitButton].selector;
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        function: clickSubmitButton,
        args: [submitSelector]
      });
      
      // Wait for submission to complete
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
    
    currentIndex++;
    
    if (recursiveMode && currentIndex < excelData.length) {
      await processRow(recursiveMode);
    } else {
      isProcessing = false;
      showAlert(`Completed row ${currentIndex}`, 'success');
    }
  } catch (error) {
    showAlert('Error filling form: ' + error.message, 'error');
    isProcessing = false;
  }
}

// Wait for page to fully load
function waitForPageLoad(tabId) {
  return new Promise((resolve) => {
    const listener = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

// Function to inject into page to fill form
function fillFormFields(formData) {
  for (const [selector, value] of Object.entries(formData)) {
    const element = document.querySelector(selector);
    if (element) {
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      element.dispatchEvent(new Event('blur', { bubbles: true }));
    }
  }
}

// Function to inject into page to click submit
function clickSubmitButton(selector) {
  const button = document.querySelector(selector);
  if (button) {
    button.click();
  }
}

// Stop processing
function stopProcessing() {
  isProcessing = false;
  showAlert('Processing stopped', 'info');
}

// Reset extension
function resetExtension() {
  detectedFields = [];
  submitButtons = [];
  selectedSubmitButton = null;
  excelData = [];
  excelHeaders = [];
  fieldMapping = {};
  currentIndex = 0;
  isProcessing = false;
  
  document.getElementById('excelFile').value = '';
  document.getElementById('recursiveMode').checked = false;
  document.getElementById('templateName').value = '';
  document.getElementById('fieldMappingContainer').classList.add('hidden');
  
  goToStep(1);
  showAlert('', '');
}

// UI helpers
function goToStep(step) {
  currentStep = step;
  
  document.getElementById('detectSection').classList.toggle('hidden', step !== 1);
  document.getElementById('mapSection').classList.toggle('hidden', step !== 2);
  document.getElementById('processSection').classList.toggle('hidden', step !== 3);
  
  for (let i = 1; i <= 3; i++) {
    const stepEl = document.getElementById(`step${i}`);
    stepEl.classList.remove('active', 'completed');
    if (i < step) {
      stepEl.classList.add('completed');
    } else if (i === step) {
      stepEl.classList.add('active');
    }
  }
}

function showAlert(message, type) {
  const alertEl = document.getElementById('alert');
  const alertText = document.getElementById('alertText');
  
  alertText.textContent = message;
  alertEl.className = 'alert';
  
  if (message) {
    alertEl.classList.add('show', `alert-${type}`);
  }
}

function updateProgress(percent) {
  document.getElementById('progressFill').style.width = percent + '%';
  document.getElementById('progressText').textContent = 
    `Processing: ${Math.round(percent)}% (${currentIndex} of ${excelData.length})`;
}
