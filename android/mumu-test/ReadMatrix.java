import com.google.zxing.qrcode.decoder.Decoder;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
public class ReadMatrix {
 public static void main(String[] args)throws Exception {
  BufferedReader in=new BufferedReader(new InputStreamReader(System.in,StandardCharsets.UTF_8));
  String expected=in.readLine();String[] rows=in.readLine().split(",");
  boolean[][] pixels=new boolean[rows.length][rows.length];
  for(int i=0;i<rows.length;i++){
   if(rows[i].length()!=rows.length)throw new IllegalArgumentException();
   for(int j=0;j<rows.length;j++)pixels[i][j]=rows[i].charAt(j)=='1';
  }
  if(!new Decoder().decode(pixels).getText().equals(expected))throw new IllegalStateException();
  System.out.println("match");
 }
}
