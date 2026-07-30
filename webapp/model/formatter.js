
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
    }
    };
  });
  