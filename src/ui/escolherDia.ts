import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { dateDeDia, diaDeDate, type Dia } from '@/dominio/datas';

export function escolherDia(atual: Dia, aoEscolher: (dia: Dia) => void, limites: { de?: Dia | null; ate?: Dia | null } = {}) {
  DateTimePickerAndroid.open({
    value: dateDeDia(atual),
    mode: 'date',
    minimumDate: limites.de ? dateDeDia(limites.de) : undefined,
    maximumDate: limites.ate ? dateDeDia(limites.ate) : undefined,
    onValueChange: (_, data) => aoEscolher(diaDeDate(data)),
  });
}
