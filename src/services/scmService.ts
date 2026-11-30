import {
  DEMO_INVENTORY_ITEMS,
  DEMO_PURCHASE_ORDERS,
  DEMO_SALES_ORDERS,
} from '../data/mockData';
import { InventoryItem, PurchaseOrder, SalesOrder } from '../types';

export function getDemoInventoryItems(): InventoryItem[] {
  return DEMO_INVENTORY_ITEMS.map((item) => ({ ...item }));
}

export function getDemoPurchaseOrders(): PurchaseOrder[] {
  return DEMO_PURCHASE_ORDERS.map((po) => ({ ...po }));
}

export function getDemoSalesOrders(): SalesOrder[] {
  return DEMO_SALES_ORDERS.map((so) => ({ ...so }));
}

export function filterInventoryItems(
  items: InventoryItem[],
  query: string,
  orgFilter: string,
  healthFilter: string
): InventoryItem[] {
  const q = query.trim().toLowerCase();
  return items.filter((item) => {
    if (q) {
      const match =
        item.itemNumber.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.subinventory.toLowerCase().includes(q);
      if (!match) return false;
    }
    if (orgFilter !== 'all' && item.organizationCode !== orgFilter) return false;
    if (healthFilter !== 'all' && item.stockHealth !== healthFilter) return false;
    return true;
  });
}

export function filterPurchaseOrders(
  orders: PurchaseOrder[],
  query: string,
  statusFilter: string
): PurchaseOrder[] {
  const q = query.trim().toLowerCase();
  return orders.filter((po) => {
    if (q) {
      const match =
        po.poNumber.toLowerCase().includes(q) ||
        po.supplierName.toLowerCase().includes(q) ||
        po.buyerName.toLowerCase().includes(q);
      if (!match) return false;
    }
    if (statusFilter !== 'all' && po.status !== statusFilter) return false;
    return true;
  });
}

export function filterSalesOrders(
  orders: SalesOrder[],
  query: string,
  statusFilter: string
): SalesOrder[] {
  const q = query.trim().toLowerCase();
  return orders.filter((so) => {
    if (q) {
      const match =
        so.orderNumber.toLowerCase().includes(q) ||
        so.customerName.toLowerCase().includes(q) ||
        so.orderType.toLowerCase().includes(q);
      if (!match) return false;
    }
    if (statusFilter !== 'all' && so.fulfillmentStatus !== statusFilter) return false;
    return true;
  });
}

export function formatCurrency(amount: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amount);
}
