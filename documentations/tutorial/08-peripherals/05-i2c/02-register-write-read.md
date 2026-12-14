---
title: 一次寄存器读写
description: 向器件寄存器写入一个字节再读回来时，总线上的字节顺序和应答位位置，以及 F103 上照事件标志走完写和读的方法。
chapter: 8
order: 2
tags:
  - blue-pill
  - i2c
difficulty: intermediate
---

# 一次寄存器读写

上一页咱们把两根线、上拉电阻和器件地址都安顿好了，也看过一次写事务的全貌。这一页咱们接着往下走，要回答的是，咱们向器件的某个寄存器写进一个字节、跟着再把它读回来的时候，总线上的字节各是什么，应答位又卡在了哪里。字节序列咱们在电脑上真摆了一遍，输出也贴出来了，写和读咱们也各自写成了函数，编译过了。

有一个前提咱们得交代在前面，这一页举例用的地址和数值全是假设的。器件地址咱们拿的是 0x2D，寄存器号拿的是 0x10，数据拿的是 0xA5，都是随手挑的，并不代表任何真实的器件。您手上那颗器件的地址和寄存器含义，得查它自己的数据手册，咱们这里只管字节在总线上的排法，这个排法是所有器件通用的。

## 器件的寄存器和总线上的字节

写寄存器这样的说法，其实总线本身并不知道。协议那层能看见的其实只有字节，就是起始条件、地址字节、数据字节、停止条件，别的没有了。所谓的寄存器，是器件内部自己的事情，多数 I2C 器件里有一组带编号的存储单元，编号也就是大家常说的寄存器号，主机开头写进去的一个字节就当了寄存器号，再写的字节就落进了那个单元。咱们想在总线上写寄存器 0x10，发出去的只是两个连续的数据字节，头一个发的是 0x10，第二个发的才是数据，器件那边自己就把头一个字节当编号处理了。

AN2824（ST 专门讲 I2C 用法示例的一份应用笔记）的主发送示例也是这么走的，主机发完地址就往数据寄存器里连续地写数据字节，协议层可是不分它们谁是谁的<RefLink id="1" preview="AN2824, 1.2.1 Polling：主发送在 ADDR 清除后向 DR 逐字节写数据" />。所以“写寄存器”是器件语义叠在字节流上的一层约定，咱们带着这层背景去看任何器件的手册时序图，也就不会迷糊了。

## 一次寄存器写：字节怎么排

咱们把写事务在电脑上摆出来了。程序就放在了 `.dsh/rewrite/scratch/02-register-write-read/` 下面，您想复跑的话，敲一遍下面的命令就行：

```bash
python3 .dsh/rewrite/scratch/02-register-write-read/byte_frames.py
```

```output
一次寄存器写：S 地址+写 寄存器号 数据 P
  主机发 0x5A  [0 1 0 1 1 0 1 0]  第1个ACK位: ACK(接收方拉低SDA)
  主机发 0x10  [0 0 0 1 0 0 0 0]  第2个ACK位: ACK(接收方拉低SDA)
  主机发 0xA5  [1 0 1 0 0 1 0 1]  第3个ACK位: ACK(接收方拉低SDA)

一次寄存器读（随机读）：S 地址+写 寄存器号 Sr 地址+读 数据 P
  主机发 0x5A  [0 1 0 1 1 0 1 0]  第1个ACK位: ACK(接收方拉低SDA)
  主机发 0x10  [0 0 0 1 0 0 0 0]  第2个ACK位: ACK(接收方拉低SDA)
  主机发 0x5B  [0 1 0 1 1 0 1 1]  第3个ACK位: ACK(接收方拉低SDA)
  从机发 0xA5  [1 0 1 0 0 1 0 1]  第4个ACK位: NACK(从机不拉低，线停在高)

七位地址 0x2D 左移一位后补写位0 = 0x5A，补读位1 = 0x5B
```

输出里行首的 S 和行尾的 P 也是协议记号，咱们念的时候把 S 读成起始条件、把 P 读成停止条件，输出里那个 Sr 咱们也照这个办法念成重复起始条件。咱们顺着念一遍。七位地址 0x2D 左移一位补上写位 0，得到的就是总线上的第一个字节 0x5A，也是咱们上一页讲过的补位手法。跟着的 0x10 和 0xA5 协议只当普通数据字节看，打头的是最高有效位（MSB），然后就一个一个地走。每个字节的后面都跟着一个应答位，写事务里三个字节的接收方都是从机，所以三下应答也都是从机拉低 SDA 的，末了主机再造一个停止条件收工。应答要是没人给的话，主机其实是能察觉的。RM0008 在状态寄存器的位定义里写了 AF 这个位，硬件收不到应答的时候就把它置起来，得由咱们软件写 0 才能清掉<RefLink id="2" preview="RM0008, 26.6.6 SR1 bit 10 AF：收不到应答时硬件置位" />。您在等地址应答的那一步顺带读一下状态寄存器 SR1 里的 AF 位，就能分清是没人应答还是卡在别处了。

## 应答位卡在哪

应答位的来历咱们上一页交代过了，一个字节的 8 个时钟走完，后面跟着的就是第 9 个时钟脉冲，应答是接收方在这个脉冲里发给发送方的<RefLink id="3" preview="RM0008, 26.3.1：第 9 个时钟脉冲里接收方发应答位" />。咱们这一页只补一个数数的角度。写事务里发字节的固定是主机，应答的固定是从机，那从机就忙了三下。到读事务里这个分工就换边了，咱们接着往下看。

## 读回一个字节：随机读

不过读比写要多绕一个弯，咱们把这个弯绕过去。咱们想读的是器件里 0x10 号单元，可是读事务一开始主机只会发地址，没法顺带说清咱们要哪个单元。通用的走法是把一次写和一次读背靠背拼起来，头一段写的还是寄存器号，然后咱们不发停止条件，而是转头就造一个重复的起始条件，再把地址字节的最低位换成 1，方向就转成读了，接着就收数据了。这个第二次的起始条件平常叫重复起始条件，英文资料里写成了 Sr。咱们上面贴的输出和标题里的随机读，说的就是这套头一段写寄存器号、再重复起始转读的拼法。RM0008 的注释里也提了一句，主模式下咱们把 START 位置起来，硬件就会在当前的字节送完之后造出重复起始<RefLink id="4" preview="RM0008, 26.3.3：主模式下置 START 位生成 ReStart 条件" />。

输出里那个读序列咱们现在能逐字节念了。头半场主机发出去的是 0x5A 加 0x10，从机就应答了两声。然后主机发的就是 0x5B，也就是 0x5A 的末位换成了 1，第三声应答也从机给了。接下来从机就把数据 0xA5 发回来了，接收方这回换成了主机，应答也就轮到主机给了。咱们这段代码只收一个字节，收完了就走，所以主机故意不应答，SDA 就停在了高处，从机看到的就是 NACK，跟着主机就造停止条件了。RM0008 在主接收一节也写明了，主机得给最后的字节回 NACK，从机收到了才放开两根线，主机随后才能造停止或者重复起始的条件<RefLink id="5" preview="RM0008, 26.3.3 Master receiver：主机对最后字节回 NACK 后从机释放 SCL 与 SDA" />。

```mermaid
flowchart LR
    S["起始条件"] --> B1["0x5A 地址+写"]
    B1 --> K1["ACK 从机"]
    K1 --> B2["0x10 寄存器号"]
    B2 --> K2["ACK 从机"]
    K2 --> SR["重复起始条件"]
    SR --> B3["0x5B 地址+读"]
    B3 --> K3["ACK 从机"]
    K3 --> B4["0xA5 从机发回"]
    B4 --> K4["NACK 主机不拉低"]
    K4 --> P["停止条件"]
```

只收一个字节还有时序上的讲究，咱们得照着次序来。RM0008 给单字节收法也写了专门的序列，应答禁用和停止条件的生成得紧跟着 ADDR 清除做，手册里记作 EV6_1 的就是这一步<RefLink id="6" preview="RM0008, 图 274 注：EV6_1 用于单字节接收，关应答与请求停止紧随 ADDR 清除" />。AN2824 的轮询示例把单字节收法列成了四步，ADDR 事件里去清的是 ACK 位，接着把 ADDR 清了，然后就请求停止了，等 RXNE 置起了再读数据（RXNE 是状态寄存器里的标志，从机发来的一个字节进到了数据寄存器、等咱们去读的时候它就置起）<RefLink id="1" />。咱们下面的 C 代码就是照这个次序写的，错一步的话最后的字节就可能应答错了。

## 在 F103 的寄存器上把写和读写出来

总线上的字节序列咱们过了一遍，落到了 F103 上，事情就变成咱们往几个寄存器里写值、再等几个标志位。RM0008 把主发送的时序分成了一串事件，图 273 的注给每个事件都配了标志操作<RefLink id="7" preview="RM0008, 图 273 注：EV5、EV6、EV8_1、EV8、EV8_2 的标志操作" />。EV5 的时候是 SB 置起，SB 就是起始条件已经发完了的标志，咱们读一遍 SR1（状态寄存器 1）之后，把地址字节写进 DR（数据寄存器）。到 EV6 咱们等的是 ADDR 置起，ADDR 表示地址阶段结束，咱们读 SR1 再读 SR2（状态寄存器 2）就把它清掉了。EV8_1 咱们做的还是往 DR 里写第一个数据字节。等咱们走到 EV8_2，TxE（数据寄存器空了）和 BTF（最后一个字节也搬完了）都置起，就该请求停止条件了。手册还提醒了一句，停止条件应当放在 EV8_2 的事件里请求，也就是 TxE 或者 BTF 置起的时候<RefLink id="8" preview="RM0008, 26.3.3：停止条件应在 EV8_2 事件、TxE 或 BTF 置起时请求" />。

咱们把两个函数写出来了，一个管的是写，另一个管的是读，外加上电的配置。写法走的是纯轮询，咱们等着标志位置起再动下一步，等待里放了超时计数，卡住了就返回负数报出位置。整个的文件在 `.dsh/rewrite/scratch/02-register-write-read/reg-template/main.c`，在放进文档之前笔者已经把它编译过了：

```bash
cmake -S .dsh/rewrite/scratch/02-register-write-read/reg-template \
      -B .dsh/rewrite/scratch/02-register-write-read/reg-build \
      -DCMAKE_BUILD_TYPE=RelWithDebInfo
cmake --build .dsh/rewrite/scratch/02-register-write-read/reg-build -j4
```

```output
[100%] Linking C executable STM32F1.elf
Generating STM32F1.bin
   text	   data	    bss	    dec	    hex	filename
    860	      1	      4	    865	    361	/home/charliechen/ST-forge/.dsh/rewrite/scratch/02-register-write-read/reg-build/STM32F1.elf
[100%] Built target STM32F1.elf
```

笔者的 main.c 编译起来是干净的，警告只出在 HAL 库自己的文件里。代码咱们就贴在下面了：

```c
#include "stm32f103xb.h"

/* 只证明能编译，没在开发板上跑过。地址 0x2D 是假设值。 */

#define DEMO_ADDR 0x2DU   /* 假设的七位器件地址 */

#define I2C_TIMEOUT 10000U

static int wait_set(volatile uint32_t *reg, uint32_t mask) {
  for (unsigned i = 0; i < I2C_TIMEOUT; ++i) {
    if ((*reg & mask) != 0U) { return 0; }
  }
  return -1;   /* 超时 */
}

static void i2c1_pins_and_clock(void) {
  RCC->APB2ENR |= RCC_APB2ENR_IOPBEN;   /* GPIOB 开时钟 */
  RCC->APB1ENR |= RCC_APB1ENR_I2C1EN;   /* I2C1 在 APB1，开时钟 */
  /* PB6=SCL，PB7=SDA：复用开漏，CNF=11，MODE=10 */
  GPIOB->CRL = (GPIOB->CRL & 0x00FFFFFFU) | 0xEE000000U;
  I2C1->CR2 = 36U;                       /* 输入时钟 36 MHz，喂给 FREQ 位 */
  I2C1->CCR = 0x00B4U;                   /* 100 kHz：36 MHz / (2*180) */
  I2C1->TRISE = 37U;                     /* 上升时间上限 1000 ns 加 1 */
  I2C1->CR1 |= I2C_CR1_PE;               /* 外设使能 */
}

/* 向 reg 写一个字节。返回 0 成功，负数是卡在哪一步。 */
static int i2c_write_reg(uint8_t addr7, uint8_t reg, uint8_t val) {
  I2C1->CR1 |= I2C_CR1_START;                    /* 造起始条件 */
  if (wait_set(&I2C1->SR1, I2C_SR1_SB) != 0) { return -1; }
  (void)I2C1->SR1;                               /* 读 SR1 清 SB，写地址 */
  I2C1->DR = (uint32_t)(addr7 << 1);             /* 最低位是 0：写 */
  if (wait_set(&I2C1->SR1, I2C_SR1_ADDR) != 0) { return -2; }
  (void)I2C1->SR1; (void)I2C1->SR2;              /* 读 SR1 再读 SR2 清 ADDR */
  I2C1->DR = reg;
  if (wait_set(&I2C1->SR1, I2C_SR1_TXE) != 0) { return -3; }
  I2C1->DR = val;
  if (wait_set(&I2C1->SR1, I2C_SR1_BTF) != 0) { return -4; }   /* EV8_2 */
  I2C1->CR1 |= I2C_CR1_STOP;                     /* 造停止条件 */
  return 0;
}

/* 从 reg 读一个字节，随机读：写寄存器号再重复起始。 */
static int i2c_read_reg(uint8_t addr7, uint8_t reg, uint8_t *out) {
  I2C1->CR1 |= I2C_CR1_START;
  if (wait_set(&I2C1->SR1, I2C_SR1_SB) != 0) { return -1; }
  (void)I2C1->SR1;
  I2C1->DR = (uint32_t)(addr7 << 1);             /* 第一段还是写 */
  if (wait_set(&I2C1->SR1, I2C_SR1_ADDR) != 0) { return -2; }
  (void)I2C1->SR1; (void)I2C1->SR2;
  I2C1->DR = reg;
  if (wait_set(&I2C1->SR1, I2C_SR1_TXE) != 0) { return -3; }

  I2C1->CR1 &= ~I2C_CR1_ACK;                     /* 只收一个字节，提前关应答 */
  I2C1->CR1 |= I2C_CR1_START;                    /* 重复起始 */
  if (wait_set(&I2C1->SR1, I2C_SR1_SB) != 0) { return -4; }
  (void)I2C1->SR1;
  I2C1->DR = (uint32_t)((addr7 << 1) | 1U);      /* 最低位是 1：读 */
  if (wait_set(&I2C1->SR1, I2C_SR1_ADDR) != 0) { return -5; }
  (void)I2C1->SR1; (void)I2C1->SR2;
  I2C1->CR1 |= I2C_CR1_STOP;                     /* 单字节收法，ADDR 清掉就请求停止 */
  if (wait_set(&I2C1->SR1, I2C_SR1_RXNE) != 0) { return -6; }
  *out = (uint8_t)I2C1->DR;
  return 0;
}
```

scratch 里的 main 函数咱们没有贴上来，它只是把配置和两个函数各调了一遍，调用完就原地空转了。

里面几个数的来历咱们交代一下，都不是拍脑袋来的。FREQ 写 36 是因为 I2C1 挂在了 APB1 上，系统跑 72 MHz 的时候 APB1 是 36 MHz，外设开头就得报自己的输入时钟，RM0008 的主模式流程头一条写的就是它<RefLink id="9" preview="RM0008, 26.3.3：主模式序列第一条是配 I2C_CR2 的外设输入时钟" />。CCR 写 0x00B4 按标准模式的公式算，一个 SCL 周期的高低各占一半，电平的长度都等于 CCR 乘 TPCLK1，36 MHz 除以 2 再除以 100 kHz 得到的是 180，也就是 0xB4 了<RefLink id="10" preview="RM0008, 26.6.8 CCR：标准模式 Thigh 与 Tlow 均为 CCR 乘 TPCLK1" />。TRISE 写 37 的依据是手册的说明，这个寄存器填的是 SCL 上升时间的上限再加 1，标准模式的上限是 1000 ns，36 MHz 下一个时钟的长度约 27.8 ns，1000 除过去得到的是 36，加上 1 就是 37 了<RefLink id="11" preview="RM0008, 26.6.9 TRISE：填最大上升时间加 1" />。上一页数据手册表 42 里 36 MHz 加 4.7 kΩ 那一行给的标准模式 CCR 值正是 0x00B4，两边对上了。

::: warning
单字节收法的几步之间是抢时间的。关应答、清 ADDR、请求停止这三步要赶在当前字节的应答脉冲之前做完，AN2824 的示例为了保证赶得上，甚至建议咱们在这几步之间屏蔽掉中断<RefLink id="1" />。咱们这段轮询代码没有开 I2C 中断，while 循环里是没人抢的，所以没做屏蔽，您要是搬进开中断的程序里，这几步就得补屏蔽了。
:::

## 往下走

字节序列和事件标志咱们都过了一遍，但是标志位在状态寄存器里的位置、哪些组合要一起读、还有勘误表给 I2C 列的条目，咱们这页没有逐一展开，都留在了下一页[控制器寄存器、状态与勘误](./03-controller-and-errata)里。写驱动之前的勘误表您值得过一遍，AN2824 的注意事项里就点了名。串口那一章咱们也是走过了轮询再走中断的，同样的次序，咱们在[轮询回显](../04-usart/03-polling-echo)和[接收中断](../04-usart/04-receive-interrupt)两页里走过一遍。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们把逻辑分析仪或者示波器接到 SDA 和 SCL 上看波形）。
要观察什么：咱们跑一次寄存器写和一次随机读，量每个字节后面第 9 个时钟脉冲里 SDA 的电平。
预期现象：咱们应当看到写事务里三个应答都是从机拉低的，读事务里最后一个字节之前主机是不拉线的，理由是应答由接收方在第九个脉冲里给出来的，单字节收法主机要回的是 NACK。
手册依据：RM0008 的 26.3.1 节写应答在第 9 个时钟脉冲，26.3.3 节写主机对最后一个收到的字节回 NACK。
记录：待填的模板，咱们还没在开发板上验证过。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="AN2824: STM32F10xxx I2C optimized examples"
    publisher="ST"
    year="2010"
    chapter="1.2.1"
    quotes="Case of a single byte to be received: In the ADDR event, clear the ACK bit. Clear ADDR. Program the STOP/START bit. Read the data after the RxNE flag is set."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2024"
    chapter="26.6.6"
    quotes="Set by hardware when no acknowledge is returned."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2024"
    chapter="26.3.1"
    quotes="A 9th clock pulse follows the 8 clock cycles of a byte transfer, during which the receiver must send an acknowledge bit to the transmitter."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2024"
    chapter="26.3.3"
    quotes="In master mode, setting the START bit causes the interface to generate a ReStart condition at the end of the current byte transfer."
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2024"
    chapter="26.3.3"
    quotes="The master sends a NACK for the last byte received from the slave. After receiving this NACK, the slave releases the control of the SCL and SDA lines."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2024"
    chapter="26.3.3 图 274 注"
    quotes="EV6_1: no associated flag event, used for 1 byte reception only. The Acknowledge disable and Stop condition generation are made just after EV6, that is after ADDR is cleared."
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2024"
    chapter="26.3.3 图 273 注"
    quotes="EV6: ADDR=1, cleared by reading SR1 register followed by reading SR2. || EV8_2: TxE=1, BTF = 1, Program Stop request."
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2024"
    chapter="26.3.3"
    quotes="Stop condition should be programmed during EV8_2 event, when either TxE or BTF is set."
  />
  <ReferenceItem
    id="9"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2024"
    chapter="26.3.3"
    quotes="Program the peripheral input clock in I2C_CR2 register in order to generate correct timings."
  />
  <ReferenceItem
    id="10"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2024"
    chapter="26.6.8"
    quotes="Sm mode or SMBus: Thigh = CCR * TPCLK1, Tlow = CCR * TPCLK1."
  />
  <ReferenceItem
    id="11"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2024"
    chapter="26.6.9"
    quotes="These bits must be programmed with the maximum SCL rise time given in the I2C bus specification, incremented by 1."
  />
</ReferenceCard>
