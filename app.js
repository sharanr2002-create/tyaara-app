
function transactionForm(){
  const f=$('#formArea');

  f.innerHTML=`
  <div class="panel">
    <h2>Submit transaction</h2>
    <form id="txnForm">
      <div class="form-grid">

        <div class="field">
          <label>Date</label>
          <input name="transaction_date" type="date"
            value="${new Date().toISOString().slice(0,10)}" required>
        </div>

        <div class="field">
          <label>Transaction type</label>
          <select name="transaction_type">
            <option>Expense</option>
            <option>Income</option>
          </select>
        </div>

        <div class="field">
          <label>Payment for</label>
          <select name="party_type" id="partyType">
            <option value="">Other / General</option>
            <option value="vendor">Vendor</option>
            <option value="worker">Worker</option>
          </select>
        </div>

        <div class="field" id="partySelectWrap" style="display:none">
          <label>Select vendor / worker</label>
          <select name="party_id" id="partyId"></select>
        </div>

        <div class="field">
          <label>Payee name</label>
          <input name="payee" id="payeeInput" required>
        </div>

        <div class="field">
          <label>Category</label>
          <input name="category" placeholder="Catering, decoration..." required>
        </div>

        <div class="field">
          <label>Amount (₹)</label>
          <input name="amount" type="number" min="0.01" step="0.01" required>
        </div>

        <div class="field">
          <label>Payment mode</label>
          <select name="payment_mode">
            ${['Cash','GPay','PhonePe','Paytm','Bank transfer','UPI','Card','Other'].map(x=>`<option>${x}</option>`).join('')}
          </select>
        </div>

        <div class="field">
          <label>Event</label>
          <select name="event_id">
            <option value="">No event selected</option>
            ${rows.events.map(e=>`<option value="${e.id}">${esc(e.name)}</option>`).join('')}
          </select>
        </div>

        <div class="field">
          <label>Receipt / photo</label>
          <input name="receipt" type="file" accept="image/*,.pdf">
        </div>

        <div class="field wide">
          <label>Description</label>
          <textarea name="description" rows="2"></textarea>
        </div>

      </div>

      <div class="actions">
        <button class="btn gold">Submit for approval</button>
        <button class="btn soft" type="button" id="cancelForm">Cancel</button>
      </div>
      <div id="txnMsg"></div>
    </form>
  </div>`;

  const partyType=$('#partyType');
  const partyId=$('#partyId');
  const partyWrap=$('#partySelectWrap');
  const payee=$('#payeeInput');

  function updateParty(){
    const type=partyType.value;
    const list=type==='vendor'?rows.vendors:type==='worker'?rows.workers:[];
    partyWrap.style.display=type?'block':'none';

    partyId.innerHTML=list.map(x=>
      `<option value="${x.id}">${esc(x.name)}</option>`
    ).join('');

    if(type && list.length){
      payee.value=list[0].name;
    }else if(type){
      payee.value='';
    }
  }

  partyType.onchange=updateParty;

  partyId.onchange=()=>{
    const list=partyType.value==='vendor'?rows.vendors:rows.workers;
    const selected=list.find(x=>x.id===partyId.value);
    if(selected)payee.value=selected.name;
  };

  $('#cancelForm').onclick=()=>f.innerHTML='';

  $('#txnForm').onsubmit=async e=>{
    e.preventDefault();

    const form=e.target;
    const fd=new FormData(form);
    const file=fd.get('receipt');
    const type=fd.get('party_type');
    const selectedId=fd.get('party_id');

    if(type && !selectedId){
      $('#txnMsg').innerHTML=msg('Please add or select a '+type+' first.');
      return;
    }

    const payload={
      org_id:orgId,
      transaction_date:fd.get('transaction_date'),
      transaction_type:fd.get('transaction_type'),
      payee:fd.get('payee'),
      category:fd.get('category'),
      amount:Number(fd.get('amount')),
      payment_mode:fd.get('payment_mode'),
      event_id:fd.get('event_id')||null,
      party_type:type||null,
      party_id:type?selectedId:null,
      description:fd.get('description'),
      created_by:user.id,
      status:'pending'
    };

    const b=form.querySelector('button');
    b.disabled=true;
    b.textContent='Submitting...';

    const {data,error}=await db.from('transactions')
      .insert(payload).select().single();

    if(error){
      $('#txnMsg').innerHTML=msg(error.message);
      b.disabled=false;
      b.textContent='Submit for approval';
      return;
    }

    if(file && file.size){
      const safe=file.name.replace(/[^a-zA-Z0-9._-]/g,'_');
      const path=`${orgId}/${data.id}/${Date.now()}_${safe}`;

      const up=await db.storage.from('tyaara-receipts')
        .upload(path,file,{upsert:false});

      if(up.error){
        $('#txnMsg').innerHTML=msg(
          'Transaction submitted, but receipt upload failed: '+up.error.message
        );
        return;
      }

      const rec=await db.from('transaction_receipts').insert({
        org_id:orgId,
        transaction_id:data.id,
        storage_path:path,
        original_filename:file.name,
        mime_type:file.type,
        uploaded_by:user.id
      });

      if(rec.error){
        $('#txnMsg').innerHTML=msg(
          'Transaction submitted; receipt metadata could not be saved: '+rec.error.message
        );
      }
    }

    await loadAll();
    page='Transactions';
    render();
  };
}
