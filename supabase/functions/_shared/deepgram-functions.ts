/**
 * Port of `pharmacy_functions.py` from the DeepgramVoiceAgent reference repository.
 * Simple in-memory storage, exactly like the reference: state lives in the running
 * instance and is not persisted. Demo data only.
 */

interface Drug {
  name: string;
  price: number;
  description: string;
  quantity: number;
}

interface Order {
  id: number;
  customer: string;
  drug: string;
  quantity: number;
  total: number;
  status: string;
}

export type FunctionResult = Record<string, unknown>;
export type AgentFunction = (args: Record<string, unknown>) => FunctionResult;

const ORDERS_DB: { orders: Map<number, Order>; nextId: number } = {
  orders: new Map(),
  nextId: 1,
};

const DRUG_DB: Record<string, Drug> = {
  aspirin: {
    name: 'Acetylsalicylic Acid',
    price: 5.99,
    description: 'Non-steroidal anti-inflammatory drug for pain relief and fever reduction',
    quantity: 30,
  },
  ibuprofen: {
    name: 'Ibuprofen',
    price: 7.99,
    description: 'Anti-inflammatory medication for pain and inflammation management',
    quantity: 20,
  },
  acetaminophen: {
    name: 'Acetaminophen',
    price: 6.99,
    description: 'Analgesic and antipyretic medication for pain and fever control',
    quantity: 25,
  },
  metformin: {
    name: 'Metformin Hydrochloride',
    price: 12.5,
    description: 'Biguanide antidiabetic medication for type 2 diabetes management',
    quantity: 60,
  },
  lisinopril: {
    name: 'Lisinopril',
    price: 8.75,
    description: 'ACE inhibitor for hypertension and heart failure treatment',
    quantity: 30,
  },
  atorvastatin: {
    name: 'Atorvastatin Calcium',
    price: 15.25,
    description: 'HMG-CoA reductase inhibitor for cholesterol management',
    quantity: 30,
  },
  omeprazole: {
    name: 'Omeprazole',
    price: 11.99,
    description: 'Proton pump inhibitor for acid reflux and ulcer treatment',
    quantity: 28,
  },
  amlodipine: {
    name: 'Amlodipine Besylate',
    price: 9.5,
    description: 'Calcium channel blocker for hypertension and angina',
    quantity: 30,
  },
  metoprolol: {
    name: 'Metoprolol Tartrate',
    price: 7.25,
    description: 'Beta-blocker for hypertension and heart rhythm disorders',
    quantity: 30,
  },
  sertraline: {
    name: 'Sertraline Hydrochloride',
    price: 13.75,
    description: 'Selective serotonin reuptake inhibitor for depression and anxiety',
    quantity: 30,
  },
};

function lookupDrug(name: string): Drug | undefined {
  return Object.hasOwn(DRUG_DB, name.toLowerCase()) ? DRUG_DB[name.toLowerCase()] : undefined;
}

/** Mirrors Python's TypeError for a missing required keyword argument. */
function required(args: Record<string, unknown>, fn: string, key: string): unknown {
  if (!(key in args))
    throw new TypeError(`${fn}() missing 1 required positional argument: '${key}'`);
  return args[key];
}

export function getDrugInfo(args: Record<string, unknown>): FunctionResult {
  const drugName = String(required(args, 'get_drug_info', 'drug_name'));
  const drug = lookupDrug(drugName);
  if (drug) {
    return {
      name: drug.name,
      description: drug.description,
      price: drug.price,
      quantity: drug.quantity,
    };
  }
  return { error: `Drug '${drugName}' not found` };
}

export function placeOrder(args: Record<string, unknown>): FunctionResult {
  const customerName = String(required(args, 'place_order', 'customer_name'));
  const drugName = String(required(args, 'place_order', 'drug_name'));
  const drug = lookupDrug(drugName);
  if (!drug) return { error: `Drug '${drugName}' not found` };

  const orderId = ORDERS_DB.nextId;
  ORDERS_DB.nextId += 1;

  const order: Order = {
    id: orderId,
    customer: customerName,
    drug: drug.name,
    quantity: drug.quantity,
    total: drug.price,
    status: 'pending',
  };
  ORDERS_DB.orders.set(orderId, order);

  return {
    order_id: orderId,
    message: `Order ${orderId} placed: ${drug.quantity} ${drug.name} for $${order.total.toFixed(2)}`,
    total: order.total,
    quantity: drug.quantity,
  };
}

export function lookupOrder(args: Record<string, unknown>): FunctionResult {
  const orderId = required(args, 'lookup_order', 'order_id');
  const order = ORDERS_DB.orders.get(Math.trunc(Number(orderId)));
  if (order) {
    return {
      order_id: orderId,
      customer: order.customer,
      drug: order.drug,
      quantity: order.quantity,
      total: order.total,
      status: order.status,
    };
  }
  return { error: `Order ${orderId} not found` };
}

/** Function mapping dictionary (FUNCTION_MAP in the reference). */
export const FUNCTION_MAP: Record<string, AgentFunction> = {
  get_drug_info: getDrugInfo,
  place_order: placeOrder,
  lookup_order: lookupOrder,
};
