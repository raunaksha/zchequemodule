
sap.ui.define([
    "sap/ui/core/format/DateFormat"
  ], function (DateFormat) {
    "use strict";
  
    return {
      formatDate: function (oDate) {
        if (!oDate) return "";
        var oDateFormat = DateFormat.getDateInstance({ pattern: "dd/MM/yyyy" });
        return oDateFormat.format(oDate);
      },
  
      // formatAmount: function (sValue) {
      //   if (!sValue) return "0.00";
      //   return parseFloat(sValue).toFixed(2);
      // },
      formatAmount: function(value) {
        if (!value) return "0.00";
        return parseFloat(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },

      /**
       * Customer Code shown alongside the raw Customer Number.
       * Uses a dedicated backend field when the service exposes one
       * (CustomerCode / Customercode / CustomerId); otherwise falls back to the
       * Customer Number with its SAP leading zeros stripped.
       */
      customerCode: function (oData) {
        if (!oData) return "";
        var sCode = oData.CustomerCode || oData.Customercode || oData.CustomerId || "";
        if (sCode) {
          return String(sCode);
        }
        var sCustomerNo = oData.Customerno || oData.customerno || "";
        return String(sCustomerNo).replace(/^0+/, "");
      }
    };
  });
  